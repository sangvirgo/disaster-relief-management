import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import {
  LogisticsResponseSupplyCandidatesClient, SupplyCandidate, SupplyCandidatePage,
} from '../integrations/response/response-supply-candidates.client';
import { EstimateFacts, lockCycle, persistEstimateBatch } from '../needs/need-estimate-batch';
import { adoptCycleCampaigns } from '../fulfillment-cycles/cycle-campaign-adoption';
import { mapReliefItemLines } from './need-extraction.logic';
import { readNeed, writeNeedAudit } from '../needs/needs.helpers';
import {
  cycleHasNeeds, loadExtractionCatalog, loadExtractionNorms, processedKeys, ProcessedStatus, recordProcessed,
} from './need-extraction.repository';
import type { ExtractionCatalogItem, ExtractionNorm } from './need-extraction.types';

export const NEED_EXTRACTION_MAX_PER_RUN = 20;
export const NEED_EXTRACTION_PAGE_SIZE = 50;
export const NEED_EXTRACTION_MAX_PAGES = 10;

export interface NeedExtractionRunSummary {
  /** Candidates with no log row that were attempted in this run (capped at NEED_EXTRACTION_MAX_PER_RUN). */
  attempted: number;
  created: number;
  noLines: number;
  skipped: number;
  failed: number;
  /** Unexpected errors (for example a database error). Not recorded, so the candidate is retried on a later run. */
  errors: number;
  /** Already processed cycles created without a campaign that adopted the campaign the SOS was attached to since. */
  adopted: number;
}

export type CandidateOutcome = ProcessedStatus | 'ERROR';

/** GEMINI_DAILY_CALL_LIMIT with the Response meaning: unset, invalid or 0 means no cap. */
export function needExtractionCallLimit(env: Record<string, string | undefined> = process.env): number {
  const parsed = Number(env.GEMINI_DAILY_CALL_LIMIT ?? '0');
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function candidateKey(candidate: Pick<SupplyCandidate, 'request_id' | 'work_cycle'>): string {
  return `${candidate.request_id}:${candidate.work_cycle}`;
}

function factsOf(candidate: SupplyCandidate): EstimateFacts {
  return {
    request_id: candidate.request_id,
    work_cycle: candidate.work_cycle,
    campaign_id: candidate.campaign_id,
    people_affected: candidate.people_affected,
    children_count: candidate.children_count,
    elderly_count: candidate.elderly_count,
  };
}

/**
 * Creates ESTIMATED lines for verified relief requests that have none yet. It never calls the Response admission route
 * (that route sets attribution locks and bumps the version), so Response is only read through the candidate scan.
 * Each candidate runs in its own transaction; a failure of one candidate is logged or counted and never stops the run.
 */
@Injectable()
export class NeedExtractionSweepService {
  private readonly logger = new Logger(NeedExtractionSweepService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly candidates: LogisticsResponseSupplyCandidatesClient,
  ) {}

  async runOnce(): Promise<NeedExtractionRunSummary> {
    const summary: NeedExtractionRunSummary = { attempted: 0, created: 0, noLines: 0, skipped: 0, failed: 0, errors: 0, adopted: 0 };
    let catalog: ExtractionCatalogItem[];
    let norms: ExtractionNorm[];
    try {
      catalog = await loadExtractionCatalog(this.dataSource);
      norms = await loadExtractionNorms(this.dataSource);
    } catch {
      this.logger.warn('NEED_EXTRACTION_CATALOG_FAILED');
      return summary;
    }
    let cursor: string | null = null;
    for (let page = 0; page < NEED_EXTRACTION_MAX_PAGES && summary.attempted < NEED_EXTRACTION_MAX_PER_RUN; page++) {
      let result: SupplyCandidatePage;
      try {
        result = await this.candidates.list(cursor, NEED_EXTRACTION_PAGE_SIZE);
      } catch {
        this.logger.warn('NEED_EXTRACTION_SCAN_FAILED');
        break;
      }
      const known = await this.knownKeys(result.items);
      summary.adopted += await this.adoptAttached(result.items.filter((candidate) => known.has(candidateKey(candidate))));
      for (const candidate of result.items) {
        if (summary.attempted >= NEED_EXTRACTION_MAX_PER_RUN) break;
        if (known.has(candidateKey(candidate))) continue;
        summary.attempted++;
        const outcome = await this.processCandidate(candidate, catalog, norms);
        if (outcome === 'CREATED') summary.created++;
        else if (outcome === 'NO_LINES') summary.noLines++;
        else if (outcome === 'SKIPPED') summary.skipped++;
        else if (outcome === 'FAILED') summary.failed++;
        else summary.errors++;
      }
      if (!result.more || !result.cursor) break;
      cursor = result.cursor;
    }
    return summary;
  }

  /**
   * A processed SOS that had no campaign may have been attached to one since. Its cycle adopts that campaign while it still
   * holds only untouched proposals, so the proposals join the campaign's warehouse demand. A failure is retried next run.
   */
  private async adoptAttached(items: readonly SupplyCandidate[]): Promise<number> {
    const attached = items.filter((candidate) => candidate.campaign_id !== null);
    if (attached.length === 0) return 0;
    try {
      return await adoptCycleCampaigns(this.dataSource, attached);
    } catch {
      this.logger.warn('NEED_EXTRACTION_CAMPAIGN_ADOPTION_FAILED');
      return 0;
    }
  }

  private async knownKeys(items: readonly SupplyCandidate[]): Promise<Set<string>> {
    try {
      return await processedKeys(this.dataSource, items);
    } catch {
      this.logger.warn('NEED_EXTRACTION_LOG_READ_FAILED');
      return new Set(items.map(candidateKey));
    }
  }

  private async processCandidate(
    candidate: SupplyCandidate,
    catalog: readonly ExtractionCatalogItem[],
    norms: readonly ExtractionNorm[],
  ): Promise<CandidateOutcome> {
    const { request_id: requestId, work_cycle: workCycle, extraction_revision: revision } = candidate;
    try {
      if (candidate.people_affected === null) {
        await recordProcessed(this.dataSource, { requestId, workCycle, revision, status: 'SKIPPED', source: null, lineCount: 0, errorCode: 'NEED_PEOPLE_MISSING' });
        return 'SKIPPED';
      }
      if (!revision && await cycleHasNeeds(this.dataSource, requestId, workCycle)) {
        await recordProcessed(this.dataSource, { requestId, workCycle, revision, status: 'SKIPPED', source: null, lineCount: 0, errorCode: 'NEED_LINE_EXISTS' });
        return 'SKIPPED';
      }

      const extraction = mapReliefItemLines({ text: candidate.relief_items_text, itemLines: candidate.item_lines, catalog, norms });
      try {
        return await this.dataSource.transaction(async (manager) => {
          const cycle = revision ? await lockCycle(manager, factsOf(candidate)) : null;
          if (cycle && (await processedKeys(manager, [candidate])).has(candidateKey(candidate))) return 'SKIPPED';
          const hasNeeds = cycle
            ? await this.preserveOrReplaceExisting(manager, cycle.id)
            : await cycleHasNeeds(manager, requestId, workCycle);
          if (hasNeeds) {
            await recordProcessed(manager, { requestId, workCycle, revision, status: 'SKIPPED', source: null, lineCount: 0, errorCode: 'NEED_LINE_EXISTS' });
            return 'SKIPPED' as const;
          }
          const batch = await persistEstimateBatch(manager, {
            admission: factsOf(candidate),
            lines: extraction.lines,
            actor: { userId: null, grants: null },
            extraction: extraction.basis,
          });
          const status: ProcessedStatus = batch.ids.length > 0 ? 'CREATED' : 'NO_LINES';
          await recordProcessed(manager, {
            requestId, workCycle, revision, status, source: extraction.basis.source, lineCount: batch.ids.length, errorCode: null,
          });
          return status;
        });
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        // A stable business or state code is recorded and not retried automatically (no endless retries).
        this.logger.warn('NEED_EXTRACTION_FAILED', `code:${error.code}`);
        await recordProcessed(this.dataSource, {
          requestId, workCycle, revision, status: 'FAILED', source: extraction.basis.source, lineCount: 0, errorCode: error.code,
        });
        return 'FAILED';
      }
    } catch {
      this.logger.warn('NEED_EXTRACTION_CANDIDATE_ERROR');
      return 'ERROR';
    }
  }

  /** Refresh only untouched estimates owned by the sweep. Confirmed and manually edited needs remain authoritative. */
  private async preserveOrReplaceExisting(manager: EntityManager, cycleId: string): Promise<boolean> {
    const needs = await manager.query(
      `SELECT id,source,version,estimate_basis->'extraction' IS NOT NULL AS from_sweep
         FROM relief_need WHERE cycle_id=$1 AND status<>'CANCELLED' ORDER BY id FOR UPDATE`, [cycleId],
    ) as Array<{ id: string; source: string; version: number; from_sweep: boolean }>;
    if (needs.some(need => need.source !== 'ESTIMATED' || !need.from_sweep || Number(need.version) !== 1)) return true;
    for (const need of needs) {
      const before = await readNeed(manager, need.id);
      await manager.query(
        `UPDATE relief_need SET cancelled_remaining=requested_quantity,status='CANCELLED',version=version+1 WHERE id=$1`, [need.id],
      );
      await writeNeedAudit(manager, null, 'NEED_CANCELLED', need.id, before, await readNeed(manager, need.id),
        'Thông tin cứu trợ đã cập nhật.');
    }
    return false;
  }
}
