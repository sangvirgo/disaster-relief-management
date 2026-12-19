import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { currentAiAdvisory } from '../ai/ai-priority-advisory';
import { aiInputHash } from '../ai/ai-risk';
import { statedSupplyText } from '../requests/stated-supply-text';

/** Verified-or-later, non-terminal statuses: the same set admission accepts. */
export const SUPPLY_CANDIDATE_STATUSES = ['VERIFIED', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS'] as const;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const filters = { route: 'response.supply-candidates' };

interface SupplyCandidateRow {
  request_id: string;
  work_cycle: number | string;
  campaign_id: string | null;
  status: string;
  people_affected: number | null;
  children_count: number | null;
  elderly_count: number | null;
  relief_items_text: string | null;
  description: string | null;
  incident_category_code?: string;
  current_description?: string | null;
  verification_revision?: string | null;
  advisory?: Record<string, unknown> | null;
  verified_at: Date | string | null;
}

/**
 * Read-only scan for Logistics need extraction. It never sets attribution locks, never bumps the request version and
 * never writes an audit row: the admission route does all of that and must not be used for scanning.
 * The approved description can yield conventional supply terms; only those terms may leave Response.
 */
@Injectable()
export class SupplyCandidatesService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(cursorValue: string | undefined, limitValue: number | undefined): Promise<Record<string, unknown>> {
    const limit = limitValue ?? 50;
    const cursor = cursorValue ? decodeKeysetCursor(cursorValue, filters) : null;
    if (cursor && (cursor.sort.length !== 1 || typeof cursor.sort[0] !== 'string' || !uuidPattern.test(cursor.id) || cursor.sort[0] !== cursor.id)) {
      throw new AppError('CURSOR_INVALID', { status: 400 });
    }
    const values: unknown[] = [[...SUPPLY_CANDIDATE_STATUSES]];
    const conditions = [
      'r.needs_relief_supplies=true',
      'NOT COALESCE(r.needs_rescue,false)',
      'r.status=ANY($1::text[])',
      `NOT EXISTS (SELECT 1 FROM request_event supplement WHERE supplement.request_id=r.id
          AND supplement.event_type='REPORTER_SUPPLEMENT' AND supplement.payload->>'pending_review'='true'
          AND NOT EXISTS (SELECT 1 FROM request_event review WHERE review.request_id=supplement.request_id
            AND review.event_type='SUPPLEMENT_REVIEW' AND review.payload->>'reviewed_event_id'=supplement.id::text))`,
    ];
    if (cursor) {
      values.push(cursor.id);
      conditions.push(`r.id>$${values.length}::uuid`);
    }
    values.push(limit + 1);
    const rows = await this.dataSource.query(
      `SELECT r.id AS request_id,r.work_cycle,r.campaign_id,r.status,
              s.people_affected,s.children_count,s.elderly_count,r.relief_items_text,approved.payload->'approved_facts'->>'description' AS description,
              r.incident_category_code,r.description AS current_description,r.verification_revision,
              to_jsonb(advisory) AS advisory,
              (SELECT MAX(e.occurred_at) FROM request_event e WHERE e.request_id=r.id AND e.event_type='REQUEST_VERIFIED') AS verified_at
         FROM assistance_request r JOIN request_subject s ON s.request_id=r.id
         LEFT JOIN request_event approved ON approved.id=r.verification_revision AND approved.request_id=r.id
         LEFT JOIN LATERAL (
           SELECT request_version,input_hash,status,review_status,
                  jsonb_build_object('relief_item_lines',extracted_json->'relief_item_lines') AS extracted_json
             FROM ai_advisory WHERE request_id=r.id ORDER BY created_at DESC,id DESC LIMIT 1
         ) advisory ON true
        WHERE ${conditions.join(' AND ')}
        ORDER BY r.id ASC LIMIT $${values.length}`,
      values,
    ) as SupplyCandidateRow[];
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const more = rows.length > limit;
    return {
      items: page.map(candidateView),
      more,
      ...(more && last ? { cursor: encodeKeysetCursor([last.request_id], last.request_id, filters) } : {}),
    };
  }
}

function candidateView(row: SupplyCandidateRow): Record<string, unknown> {
  const current = currentAiAdvisory(row.advisory ?? undefined, {
    incidentCategoryCode: row.incident_category_code ?? '',
    description: row.current_description ?? null,
    reliefItemsText: row.relief_items_text,
    peopleAffected: row.people_affected, childrenCount: row.children_count, elderlyCount: row.elderly_count,
    needsRescue: false, needsReliefSupplies: true,
  }, Number(row.work_cycle));
  const extracted = current?.extracted_json as { relief_item_lines?: unknown[] } | null | undefined;
  const lines = current?.status === 'COMPLETED' && current.review_status !== 'REJECTED'
    ? extracted?.relief_item_lines ?? [] : [];
  const text = statedSupplyText(row.relief_items_text, row.description);
  return {
    request_id: row.request_id,
    work_cycle: Number(row.work_cycle),
    campaign_id: row.campaign_id ?? null,
    status: row.status,
    people_affected: row.people_affected ?? null,
    children_count: row.children_count ?? null,
    elderly_count: row.elderly_count ?? null,
    relief_items_text: text,
    ...(row.verification_revision ? {
      item_lines: lines,
      extraction_revision: aiInputHash(JSON.stringify([row.verification_revision, text, lines])),
    } : {}),
    verified_at: row.verified_at ? new Date(row.verified_at).toISOString() : null,
  };
}
