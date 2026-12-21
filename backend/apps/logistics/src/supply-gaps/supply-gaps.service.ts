import { buildWarehousePlans, readReplenishmentParameters, type ReplenishmentPlan } from './replenishment-input';
import { localWarehouse } from '../stock/stock.scope';
import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, IdempotentResult } from '@c48/technical/idempotency/idempotency';
import { requireIdempotencyKey as idempotencyKey } from '@c48/technical/http/response-headers';
import { LogisticsIdentityService } from '../auth/logistics-identity.service';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { CampaignWarehouseService } from '../campaign-warehouses/campaign-warehouses.service';
import { quantityUnits, decimalFromUnits, validateQuantity } from '../common/quantity';
import { CreateDriveDto, DriveItemDto } from '../drives/drives.dto';
import { assertExpectedVersion } from '../drives/drives.helpers';
import { DriveCommandRequest, DrivesService } from '../drives/drives.service';
import {
  buildDriveDraft, GapSeverity, ItemScale, reopensAfterDismissal, WarehouseGap,
} from './supply-gap.calculator';
import { AcceptSupplyGapDto, AcceptSupplyGapOverridesDto, AddPrepareWarningDto, ApproveSupplyGapDto, DismissSupplyGapDto, UpdateReplenishmentParametersDto } from './supply-gaps.dto';
import {
  assertSupplyGapOpen, readSupplyGap, requireSupplyGapPermission, SUPPLY_GAP_LIVE_NEED_STATUSES, redactSupplyGap,
} from './supply-gaps.helpers';

export type SupplyGapCommandRequest = DriveCommandRequest;

export interface SupplyGapRecomputeSummary {
  /** Warehouses whose gaps were recomputed in their own transaction. */
  warehouses: number;
  /** Warehouses whose transaction failed; the failure is logged with a stable code and never thrown. */
  failed: number;
}

/** Drafts run for a week; the window is refreshed only after it has closed (see draftWindow). */
const DRAFT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_DISMISS_DAYS = 7;
/** Upper bound of Response lookups per recompute run, so an outage or a large backlog cannot stall the job. */
const CAMPAIGN_SWEEP_LIMIT = 50;

interface LockedGapRow extends Record<string, unknown> {
  id: string;
  warehouse_id: string;
  item_id: string;
  status: string;
  severity: GapSeverity;
  version: number | string;
  draft: Record<string, unknown>;
  plan: ReplenishmentPlan | null;
  reason_codes: string[];
}

function errorCode(error: unknown): string {
  return error instanceof AppError ? error.code : 'UNEXPECTED_ERROR';
}

async function writeAudit(
  manager: Pick<EntityManager, 'query'>,
  actorId: string | null,
  action: string,
  id: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  reason: string | null,
): Promise<void> {
  await manager.query(
    `INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state,reason)
     VALUES ($1,$2,'supply_gap',$3,$4::jsonb,$5::jsonb,$6)`,
    [actorId, action, id, before ? JSON.stringify(before) : null, JSON.stringify(after), reason],
  );
}

/** Keeps the draft window while it is still open; otherwise opens a fresh seven-day window starting now. */
function draftWindow(prior: Record<string, unknown> | undefined, now: Date): { opens_at: Date; closes_at: Date } {
  const priorOpens = typeof prior?.opens_at === 'string' ? Date.parse(prior.opens_at) : Number.NaN;
  const priorCloses = typeof prior?.closes_at === 'string' ? Date.parse(prior.closes_at) : Number.NaN;
  if (Number.isFinite(priorOpens) && Number.isFinite(priorCloses) && priorCloses > now.getTime()) {
    return { opens_at: new Date(priorOpens), closes_at: new Date(priorCloses) };
  }
  return { opens_at: now, closes_at: new Date(now.getTime() + DRAFT_WINDOW_MS) };
}

/** Builds the existing CreateDriveDto from the stored draft; the drive rules then validate it as for any other drive. */
function driveRequestFor(row: LockedGapRow, overrides: AcceptSupplyGapOverridesDto | undefined): CreateDriveDto {
  const draft = row.draft;
  const campaignId = typeof draft.campaign_id === 'string' ? draft.campaign_id : null;
  const opensAt = overrides?.opens_at ?? (typeof draft.opens_at === 'string' ? draft.opens_at : null);
  const closesAt = overrides?.closes_at ?? (typeof draft.closes_at === 'string' ? draft.closes_at : null);
  return {
    title: overrides?.title ?? String(draft.title ?? ''),
    description: overrides?.description !== undefined ? overrides.description : (typeof draft.description === 'string' ? draft.description : null),
    intake_warehouse_id: row.warehouse_id,
    ...(campaignId ? { campaign_id: campaignId } : {}),
    ...(opensAt ? { opens_at: opensAt } : {}),
    ...(closesAt ? { closes_at: closesAt } : {}),
    items: overrides?.items ?? (draft.items as DriveItemDto[]),
  };
}

/** Recomputes proposals and records the manager's decision and approved outputs. */
@Injectable()
export class SupplyGapsService {
  private readonly logger = new Logger('LogisticsSupplyGaps');

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: IdempotencyService,
    private readonly sessions: LogisticsSessionService,
    private readonly drives: DrivesService,
    private readonly campaignWarehouses: CampaignWarehouseService,
    private readonly identity: LogisticsIdentityService,
  ) {}

  /**
   * Recomputes gaps for one warehouse, or for every active warehouse and warehouse with an open gap. Each warehouse
   * runs in its own transaction under pg_advisory_xact_lock. Never throws: failures are logged and counted.
   */
  async recompute(warehouseId?: string): Promise<SupplyGapRecomputeSummary> {
    await this.reevaluateCampaignsWithoutPrimary();
    let warehouseIds: string[];
    try {
      warehouseIds = warehouseId ? [warehouseId] : await this.candidateWarehouseIds();
    } catch (error) {
      this.logger.warn({ code: errorCode(error) }, 'Supply gap warehouse selection failed');
      return { warehouses: 0, failed: 1 };
    }
    let processed = 0;
    let failed = 0;
    for (const id of warehouseIds) {
      try {
        await this.dataSource.transaction((manager) => this.recomputeWarehouse(manager, id));
        processed += 1;
      } catch (error) {
        failed += 1;
        this.logger.warn({ code: errorCode(error) }, 'Supply gap recomputation failed');
      }
    }
    return { warehouses: processed, failed };
  }

  async refresh(request: Request): Promise<SupplyGapRecomputeSummary> {
    const session = await this.sessions.require(request);
    requireSupplyGapPermission(session, 'SUPPLY_GAP_MANAGE');
    return this.recompute();
  }

  /**
   * A YELLOW "prepare ahead" warning chosen by a manager. It carries no demand and no shortage, so it cannot become a
   * drive by itself. Repeating it, or adding over an open computed gap, changes nothing.
   */
  async addPrepareWarning(dto: AddPrepareWarningDto, request: Request): Promise<{ added: boolean }> {
    const session = await this.sessions.require(request);
    requireSupplyGapPermission(session, 'SUPPLY_GAP_MANAGE');
    return this.dataSource.transaction(async (manager) => {
      const found = await manager.query(
        `SELECT COALESCE(b.on_hand - b.reserved,0)::text AS available
           FROM warehouse w CROSS JOIN item i
           LEFT JOIN stock_balance b ON b.warehouse_id=w.id AND b.item_id=i.id
          WHERE w.id=$1 AND i.id=$2 AND w.status='ACTIVE' AND i.status='ACTIVE'`,
        [dto.warehouse_id, dto.item_id],
      ) as Array<{ available: string }>;
      if (!found[0]) throw new AppError('NOT_FOUND', { status: 404 });
      const rows = await manager.query(
        `INSERT INTO supply_gap (warehouse_id,item_id,demand,supply,gap_qty,severity,reason_codes,draft)
         VALUES ($1,$2,0,GREATEST($3::numeric,0),0,'YELLOW',ARRAY['MANUAL_PREPARE'],'{}'::jsonb)
         ON CONFLICT (warehouse_id,item_id) WHERE status='OPEN' DO NOTHING
         RETURNING id`,
        [dto.warehouse_id, dto.item_id, found[0].available],
      ) as Array<{ id: string }>;
      if (rows[0]) await writeAudit(manager, session.userId, 'SUPPLY_GAP_OPENED', rows[0].id, null, { status: 'OPEN', severity: 'YELLOW' }, 'MANUAL_PREPARE');
      return { added: Boolean(rows[0]) };
    });
  }

  async accept(id: string, dto: AcceptSupplyGapDto, request: SupplyGapCommandRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const local = localWarehouse(session.grants);
    if (!local) requireSupplyGapPermission(session, 'SUPPLY_GAP_MANAGE');
    else if ((await readSupplyGap(this.dataSource, id)).warehouse_id !== local) throw new AppError('FORBIDDEN', { status: 403 });
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.supply-gaps.accept',
      key: idempotencyKey(request),
      requestHash: canonicalRequestHash({ id, ...dto }),
      execute: async (manager) => {
        // The row lock serializes accept and dismiss, and the drive is created while the lock is held, so one gap can
        // never produce two drives. DrivesService.create runs its own transaction and idempotency record.
        const row = await this.lockGap(manager, id);
        assertExpectedVersion(row.version, dto.expected_version);
        assertSupplyGapOpen(row.status);
        if (row.severity !== 'RED') throw new AppError('SUPPLY_GAP_WARNING_ONLY', { status: 409 });
        const before = { id, status: row.status, severity: row.severity, version: Number(row.version) };
        const input = driveRequestFor(row, dto.overrides);
        if (local) delete input.campaign_id;
        const drive = await this.drives.create(input, request);
        const driveId = String(drive.value.id);
        await manager.query(
          "UPDATE supply_gap SET status='ACCEPTED', drive_id=$2, version=version+1, updated_at=now() WHERE id=$1",
          [id, driveId],
        );
        const after = await readSupplyGap(manager, id);
        await writeAudit(manager, session.userId, 'SUPPLY_GAP_ACCEPTED', id, before, after, null);
        return { status: 200, value: local ? redactSupplyGap(after) : after, resource: { type: 'supply_gap', id } };
      },
      replay: (manager, resource) => {
        if (!resource || resource.type !== 'supply_gap') throw new AppError('INTERNAL_ERROR', { status: 500 });
        return readSupplyGap(manager, resource.id).then(gap => local ? redactSupplyGap(gap) : gap);
      },
    });
  }

  async parameters(request: Request) {
    const session = await this.sessions.require(request);
    const local = localWarehouse(session.grants);
    if (!local) requireSupplyGapPermission(session, 'SUPPLY_GAP_VIEW');
    const parameters = await readReplenishmentParameters(this.dataSource);
    const editor = !local && parameters.updated_by ? await this.identity.displayName(parameters.updated_by).catch(() => null) : null;
    return { ...parameters, updated_by_name: editor };
  }

  async updateParameters(dto: UpdateReplenishmentParametersDto, request: SupplyGapCommandRequest) {
    const session = await this.sessions.require(request);
    requireSupplyGapPermission(session, 'SUPPLY_GAP_MANAGE');
    if (dto.min_days >= dto.max_days) {
      throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Số ngày tồn tối thiểu phải nhỏ hơn số ngày tồn tối đa.' });
    }
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.supply-gaps.parameters',
      key: idempotencyKey(request),
      requestHash: canonicalRequestHash(dto),
      execute: async (manager) => {
        const before = await readReplenishmentParameters(manager, true);
        assertExpectedVersion(before.version, dto.expected_version);
        await manager.query(
          'UPDATE replenishment_parameter SET min_days=$1,max_days=$2,season_factor=$3,version=version+1,updated_by=$4,updated_at=now() WHERE id=1',
          [dto.min_days, dto.max_days, dto.season_factor, session.userId],
        );
        const after = await readReplenishmentParameters(manager);
        await manager.query(`INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state)
          VALUES ($1,'REPLENISHMENT_PARAMETERS_UPDATED','replenishment_parameter','1',$2::jsonb,$3::jsonb)`,
        [session.userId, JSON.stringify(before), JSON.stringify(after)]);
        return { status: 200, value: after, resource: null };
      },
      replay: manager => readReplenishmentParameters(manager),
    });
  }

  async approve(id: string, dto: ApproveSupplyGapDto, request: SupplyGapCommandRequest) {
    const session = await this.sessions.require(request);
    requireSupplyGapPermission(session, 'SUPPLY_GAP_MANAGE');
    const result = await this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.supply-gaps.approve',
      key: idempotencyKey(request),
      requestHash: canonicalRequestHash({ id, ...dto }),
      execute: async (manager) => {
        const [identity] = await manager.query('SELECT warehouse_id FROM supply_gap WHERE id=$1', [id]) as Array<{ warehouse_id: string }>;
        if (!identity) throw new AppError('NOT_FOUND', { status: 404 });
        const warehouseId = identity.warehouse_id;
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`supply-gap:${warehouseId}`]);
        const row = await this.lockGap(manager, id);
        if (row.status === 'EXPIRED' && Number(row.version) !== dto.expected_version) {
          return { status: 409, value: await this.approvalView(manager, id), resource: { type: 'supply_gap', id } };
        }
        assertSupplyGapOpen(row.status);
        if (row.reason_codes?.includes('MANUAL_PREPARE')) throw new AppError('SUPPLY_GAP_WARNING_ONLY', { status: 409 });
        const now = new Date();
        const [proposal] = await buildWarehousePlans(manager, warehouseId, now, [row.item_id]);
        const previousSpare = row.plan?.candidates.find(candidate => candidate.id === row.plan?.chosen_source_id)?.spare;
        const plan = proposal?.plan;
        const currentSpare = plan?.candidates.find(candidate => candidate.id === row.plan?.chosen_source_id)?.spare;
        if (!proposal || !row.plan || Number(row.version) !== dto.expected_version ||
            plan?.quantity !== row.plan.quantity || plan.chosen_source_id !== row.plan.chosen_source_id || previousSpare !== currentSpare) {
          if (proposal) {
            await this.upsertGap(manager, warehouseId, proposal.gap, this.draftFor(warehouseId, proposal.gap, row.draft, now), proposal.plan);
          } else {
            await this.expireMissing(manager, warehouseId, [row.item_id], true);
          }
          return { status: 409, value: await this.approvalView(manager, id), resource: { type: 'supply_gap', id } };
        }
        const { gap } = proposal;
        const edits = approvalQuantities(dto, proposal.plan, gap.scale);
        let transferId: string | null = null;
        let driveId: string | null = null;
        if (edits.transfer > 0n) {
          const [transfer] = await manager.query(
            `INSERT INTO stock_transfer (destination_warehouse_id,source_warehouse_id,status,created_by,supply_gap_id)
             VALUES ($1,$2,'SELECTED',$3,$4) RETURNING id`,
            [warehouseId, edits.sourceId, session.userId, id],
          ) as Array<{ id: string }>;
          transferId = transfer!.id;
          await manager.query('INSERT INTO stock_transfer_line (transfer_id,item_id,quantity) VALUES ($1,$2,$3)',
            [transferId, row.item_id, decimalFromUnits(edits.transfer, gap.scale)]);
        }
        if (edits.drive > 0n) {
          const draft = this.draftFor(warehouseId, { ...gap, gap: edits.drive }, row.draft, now);
          const drive = await this.drives.createInTransaction(manager, driveRequestFor({ ...row, draft }, dto.drive), session, { replenishment: true });
          driveId = String(drive.id);
        }
        const approved = { source_warehouse_id: edits.sourceId, transfer_qty: decimalFromUnits(edits.transfer, gap.scale),
          drive_qty: decimalFromUnits(edits.drive, gap.scale) };
        await this.upsertGap(manager, warehouseId, gap, this.draftFor(warehouseId, gap, row.draft, now), plan);
        await manager.query(
          `UPDATE supply_gap SET status='ACCEPTED',transfer_id=$2,drive_id=$3,
             plan=plan || jsonb_build_object('approved',$4::jsonb),version=$5,updated_at=now() WHERE id=$1`,
          [id, transferId, driveId, JSON.stringify(approved), Number(row.version) + 1],
        );
        const value = await this.approvalView(manager, id);
        await writeAudit(manager, session.userId, 'SUPPLY_GAP_APPROVED', id, row, {
          ...value, plan: { ...proposal.plan, computed_at: now.toISOString() }, edits: dto,
          approved,
        }, null);
        return { status: 200, value, resource: { type: 'supply_gap', id } };
      },
      replay: (manager, resource) => this.approvalView(manager, resource!.id),
    });
    if (result.status === 409) {
      throw new AppError('SUPPLY_GAP_STALE', { status: 409, details: { gap: result.value.gap },
        userMessage: 'Số liệu đã thay đổi, vui lòng xem lại đề xuất.' });
    }
    return result;
  }

  private async approvalView(manager: EntityManager, id: string) {
    const gap = await readSupplyGap(manager, id);
    const [transfer] = gap.transfer_id
      ? await manager.query('SELECT code FROM stock_transfer WHERE id=$1', [gap.transfer_id]) as Array<{ code: string }>
      : [];
    return { gap, transfer_code: transfer?.code ?? null, drive_id: gap.drive_id };
  }

  async dismiss(id: string, dto: DismissSupplyGapDto, request: SupplyGapCommandRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    requireSupplyGapPermission(session, 'SUPPLY_GAP_MANAGE');
    const reason = dto.reason.trim();
    const days = dto.dismissed_days ?? DEFAULT_DISMISS_DAYS;
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.supply-gaps.dismiss',
      key: idempotencyKey(request),
      requestHash: canonicalRequestHash({ id, ...dto, reason }),
      execute: async (manager) => {
        const row = await this.lockGap(manager, id);
        assertExpectedVersion(row.version, dto.expected_version);
        assertSupplyGapOpen(row.status);
        const before = { id, status: row.status, version: Number(row.version) };
        await manager.query(
          `UPDATE supply_gap SET status='DISMISSED', dismissed_reason=$2,
                  dismissed_until=now()+($3::int * interval '1 day'), version=version+1, updated_at=now()
            WHERE id=$1`,
          [id, reason, days],
        );
        const after = await readSupplyGap(manager, id);
        await writeAudit(manager, session.userId, 'SUPPLY_GAP_DISMISSED', id, before, after, reason);
        return { status: 200, value: after, resource: { type: 'supply_gap', id } };
      },
      replay: (manager, resource) => {
        if (!resource || resource.type !== 'supply_gap') throw new AppError('INTERNAL_ERROR', { status: 500 });
        return readSupplyGap(manager, resource.id);
      },
    });
  }

  private async lockGap(manager: EntityManager, id: string): Promise<LockedGapRow> {
    const rows = await manager.query(
      'SELECT id,warehouse_id,item_id,status,severity,version,draft,plan,reason_codes FROM supply_gap WHERE id=$1 FOR UPDATE',
      [id],
    ) as LockedGapRow[];
    const row = rows[0];
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    return row;
  }

  /**
   * Campaigns that need a PRIMARY but have none yet: ACTIVE snapshots, plus campaigns with live needs (a campaign may not
   * have a snapshot until someone reads it). Bounded per run; a campaign with no eligible warehouse is retried next run.
   */
  private async reevaluateCampaignsWithoutPrimary(): Promise<void> {
    let campaignIds: string[];
    try {
      const rows = await this.dataSource.query(
        `SELECT s.campaign_id FROM campaign_area_snapshot s
          WHERE s.status='ACTIVE' AND NOT EXISTS (SELECT 1 FROM campaign_warehouse cw WHERE cw.campaign_id=s.campaign_id AND cw.role='PRIMARY')
         UNION
         SELECT DISTINCT fc.campaign_id FROM fulfillment_cycle fc JOIN relief_need rn ON rn.cycle_id=fc.id
          WHERE fc.campaign_id IS NOT NULL AND rn.status = ANY($1::text[])
            AND NOT EXISTS (SELECT 1 FROM campaign_warehouse cw WHERE cw.campaign_id=fc.campaign_id AND cw.role='PRIMARY')
         ORDER BY campaign_id LIMIT $2`,
        [[...SUPPLY_GAP_LIVE_NEED_STATUSES], CAMPAIGN_SWEEP_LIMIT],
      ) as Array<{ campaign_id: string }>;
      campaignIds = rows.map((row) => row.campaign_id);
    } catch (error) {
      this.logger.warn({ code: errorCode(error) }, 'Supply gap campaign selection failed');
      return;
    }
    for (const campaignId of campaignIds) {
      try {
        await this.campaignWarehouses.reevaluateCampaign(campaignId);
      } catch (error) {
        this.logger.warn({ code: errorCode(error) }, 'Supply gap campaign assignment failed');
      }
    }
  }

  private async candidateWarehouseIds(): Promise<string[]> {
    const rows = await this.dataSource.query(
      `SELECT id AS warehouse_id FROM warehouse WHERE status='ACTIVE'
       UNION SELECT warehouse_id FROM supply_gap WHERE status='OPEN' ORDER BY warehouse_id`,
    ) as Array<{ warehouse_id: string }>;
    return rows.map((row) => row.warehouse_id);
  }

  private async recomputeWarehouse(manager: EntityManager, warehouseId: string): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`supply-gap:${warehouseId}`]);
    const now = new Date();
    const proposals = await buildWarehousePlans(manager, warehouseId, now);

    const open = await manager.query(
      "SELECT item_id, draft FROM supply_gap WHERE warehouse_id=$1 AND status='OPEN'",
      [warehouseId],
    ) as Array<{ item_id: string; draft: Record<string, unknown> }>;
    const openDrafts = new Map(open.map((row) => [row.item_id, row.draft]));
    const dismissed = await manager.query(
      `SELECT DISTINCT ON (item_id) item_id, severity, gap_qty::text AS gap_qty
         FROM supply_gap WHERE warehouse_id=$1 AND status='DISMISSED' AND dismissed_until > now()
        ORDER BY item_id, dismissed_until DESC`,
      [warehouseId],
    ) as Array<{ item_id: string; severity: GapSeverity; gap_qty: string }>;
    const dismissedByItem = new Map(dismissed.map((row) => [row.item_id, row]));

    for (const { gap, plan } of proposals) {
      const marker = dismissedByItem.get(gap.item_id);
      const dismissedMarker = marker ? { severity: marker.severity, gap: quantityUnits(marker.gap_qty, gap.scale) } : null;
      if (!reopensAfterDismissal({ severity: gap.severity, gap: gap.gap }, dismissedMarker)) continue;
      const draft = this.draftFor(warehouseId, gap, openDrafts.get(gap.item_id), now);
      await this.upsertGap(manager, warehouseId, gap, draft, plan);
    }
    await this.expireMissing(manager, warehouseId, proposals.map(({ gap }) => gap.item_id));
  }

  private draftFor(
    warehouseId: string,
    gap: WarehouseGap,
    prior: Record<string, unknown> | undefined,
    now: Date,
  ): Record<string, unknown> {
    const window = draftWindow(prior, now);
    const item: ItemScale = { item_id: gap.item_id, scale: gap.scale, name: gap.item_name };
    return buildDriveDraft({
      warehouse_id: warehouseId,
      item,
      gap: gap.gap,
      ...(gap.campaign_ids[0] ? { campaign_id: gap.campaign_ids[0] } : {}),
      opens_at: window.opens_at,
      closes_at: window.closes_at,
    });
  }

  /** Inserts or refreshes the OPEN row for (warehouse, item). Bumps version only when the content changed. */
  private async upsertGap(manager: EntityManager, warehouseId: string, gap: WarehouseGap, draft: Record<string, unknown>, plan: ReplenishmentPlan): Promise<void> {
    const scale = gap.scale;
    const rows = await manager.query(
      `INSERT INTO supply_gap (warehouse_id,item_id,demand,supply,pledged,gap_qty,severity,status,campaign_ids,backup_warehouse_ids,
                               reason_codes,draft,plan,computed_at,updated_at)
       VALUES ($1,$2,$3::numeric,$4::numeric,$5::numeric,$6::numeric,$7,'OPEN',$8::uuid[],$9::uuid[],$10::text[],$11::jsonb,$12::jsonb,now(),now())
       ON CONFLICT (warehouse_id,item_id) WHERE status='OPEN' DO UPDATE SET
         demand=EXCLUDED.demand, supply=EXCLUDED.supply, pledged=EXCLUDED.pledged, gap_qty=EXCLUDED.gap_qty,
         severity=EXCLUDED.severity, campaign_ids=EXCLUDED.campaign_ids, backup_warehouse_ids=EXCLUDED.backup_warehouse_ids,
         reason_codes=EXCLUDED.reason_codes, draft=EXCLUDED.draft, plan=EXCLUDED.plan,
         version=CASE WHEN (supply_gap.demand,supply_gap.supply,supply_gap.pledged,supply_gap.gap_qty,supply_gap.severity,
                            supply_gap.campaign_ids,supply_gap.backup_warehouse_ids,supply_gap.reason_codes,supply_gap.draft,supply_gap.plan)
                       IS DISTINCT FROM (EXCLUDED.demand,EXCLUDED.supply,EXCLUDED.pledged,EXCLUDED.gap_qty,EXCLUDED.severity,
                            EXCLUDED.campaign_ids,EXCLUDED.backup_warehouse_ids,EXCLUDED.reason_codes,EXCLUDED.draft,EXCLUDED.plan)
                 THEN supply_gap.version+1 ELSE supply_gap.version END,
         computed_at=now(), updated_at=now()
       RETURNING id, (xmax = 0) AS inserted`,
      [
        warehouseId, gap.item_id,
        decimalFromUnits(gap.demand, scale), decimalFromUnits(gap.supply, scale), decimalFromUnits(gap.pledged, scale),
        decimalFromUnits(gap.gap, scale), gap.severity, gap.campaign_ids, gap.backup_warehouse_ids, gap.reason_codes,
        JSON.stringify(draft), JSON.stringify(plan),
      ],
    ) as Array<{ id: string; inserted: boolean }>;
    const row = rows[0];
    if (row?.inserted) {
      await writeAudit(manager, null, 'SUPPLY_GAP_OPENED', row.id, null, {
        id: row.id, warehouse_id: warehouseId, item_id: gap.item_id, severity: gap.severity, status: 'OPEN',
      }, 'SUPPLY_GAP_RECOMPUTED');
    }
  }

  private async expireMissing(manager: EntityManager, warehouseId: string, itemIds: string[], onlyThese = false): Promise<void> {
    const result = await manager.query(
      `UPDATE supply_gap SET status='EXPIRED', version=version+1, updated_at=now()
        WHERE warehouse_id=$1 AND status='OPEN' AND (item_id = ANY($2::uuid[])) = $3 AND NOT ('MANUAL_PREPARE' = ANY(reason_codes))
        RETURNING id, severity`,
      [warehouseId, itemIds, onlyThese],
    ) as Array<{ id: string; severity: GapSeverity }> | [Array<{ id: string; severity: GapSeverity }>, number];
    const expired = Array.isArray(result[0]) ? result[0] : result as Array<{ id: string; severity: GapSeverity }>;
    for (const row of expired) {
      await writeAudit(manager, null, 'SUPPLY_GAP_EXPIRED', row.id, { status: 'OPEN' }, { status: 'EXPIRED', severity: row.severity }, 'SUPPLY_GAP_RECOMPUTED');
    }
  }
}

export function approvalQuantities(dto: ApproveSupplyGapDto, plan: ReplenishmentPlan, scale: number) {
  const max = quantityUnits(plan.quantity, scale);
  const quantity = dto.quantity == null ? max : quantityUnits(validateQuantity(dto.quantity, scale), scale);
  const sourceId = dto.source_warehouse_id ?? plan.chosen_source_id;
  const source = plan.candidates.find(candidate => candidate.id === sourceId && candidate.eligible);
  const spare = quantityUnits(source?.spare ?? '0', scale);
  const transfer = dto.transfer_quantity == null ? (quantity < spare ? quantity : spare)
    : quantityUnits(validateQuantity(dto.transfer_quantity, scale, { allowZero: true }), scale);
  if (quantity <= 0n || quantity > max || (dto.source_warehouse_id && !source) || transfer > spare || transfer > quantity) {
    throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Số lượng hoặc kho nguồn không phù hợp với đề xuất.' });
  }
  return { sourceId: transfer > 0n ? sourceId : null, transfer, drive: quantity - transfer };
}
