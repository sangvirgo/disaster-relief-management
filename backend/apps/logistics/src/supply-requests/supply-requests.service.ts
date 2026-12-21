import { allocateRouteStock } from './route-allocation';
import { Injectable } from '@nestjs/common';
import { assertNeedQuantityCap, type CapFacts } from '../needs/need-quantity-cap';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, IdempotentResult } from '@c48/technical/idempotency/idempotency';
import { requireIdempotencyKey } from '@c48/technical/http/response-headers';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { assertQuantityCap, decimalFromUnits, quantityUnits, trimTrailingFractionZeros as trimQuantity, validateQuantity } from '../common/quantity';
import { LogisticsResponseMissionClient, ResponseMission } from '../integrations/response/response-mission.client';
import { lockCycle } from '../needs/need-estimate-batch';
import { readNeed, writeNeedAudit } from '../needs/needs.helpers';
import { ResponseAdmission, ResponseAdmissionClient } from '../needs/response-admission.client';
import { CancelSupplyRequestDto, CreateSupplyRequestDto, DeliverSupplyRequestDto, HandOverSupplyRequestDto } from './supply-requests.dto';
import {
  cancelReadySupply, chooseWarehouse, loadSupplyLines, loadSupplyRequest, loadWarehouseCandidates, lockMissionSupply, needStatus, newPickupCode, requestState,
  requireHandover, SUPPLY_MISSION_STATUSES, SUPPLY_REQUEST_EXPIRY_HOURS, supplyActor, SupplyRequestCommand, SupplyRequestRow,
  teamView, WantedLine, warehouseQueueView, writeSupplyAudit,
} from './supply-requests.helpers';

interface ItemRow {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  scale: number | string;
}

interface NeedLockRow {
  estimated_quantity: string | null;
  id: string;
  item_id: string;
  requested_quantity: string;
  status: 'OPEN' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'CANCELLED';
  source: 'DECLARED' | 'ESTIMATED' | 'CONFIRMED';
  version: number | string;
}

interface CommitmentTotals {
  unsettled: bigint;
  delivered: bigint;
  reserved: bigint;
}

/**
 * Supply requests (user decision 2026-11-26): the only way goods leave a warehouse for a mission.
 *
 * create  — the team leader (or a coordinator on behalf) lists goods; the system confirms the SOS needs, picks one
 *           warehouse, reserves what it holds and gives a six-digit pickup code. No approval step.
 * handOver — warehouse staff type the team's code; the reserved goods are issued. Delivery is recorded at the SOS.
 * cancel  — the team, the coordinator or the warehouse cancels an open request; the reservation is released.
 * Expiry is handled by SupplyRequestExpiryService.
 */
@Injectable()
export class SupplyRequestsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: IdempotencyService,
    private readonly sessions: LogisticsSessionService,
    private readonly missions: LogisticsResponseMissionClient,
    private readonly admission: ResponseAdmissionClient,
  ) {}

  async create(dto: CreateSupplyRequestDto, request: SupplyRequestCommand): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const key = requireIdempotencyKey(request);
    const itemIds = [...new Set(dto.lines.map((line) => line.item_id))];

    const idempotent = {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.supply-requests.create',
      key,
      requestHash: canonicalRequestHash({ dto }),
    };
    const replay = async (manager: EntityManager, resource: { type: string; id: string } | null): Promise<Record<string, unknown>> => {
      if (resource?.type !== 'supply_request') throw new AppError('INTERNAL_ERROR', { status: 500 });
      const row = await loadSupplyRequest(manager, resource.id);
      if (row.requested_by !== session.userId) throw new AppError('NOT_FOUND', { status: 404 });
      return teamView(row, await loadSupplyLines(manager, [row.id]));
    };

    // Resolve membership, the route plan and admission before taking local locks.
    let mission: ResponseMission;
    let admission: ResponseAdmission;
    const targetAdmissions = new Map<string, ResponseAdmission>();
    let onBehalf: boolean;
    try {
      mission = await this.missions.getMission(dto.mission_id, dto.request_id);
      if (!(SUPPLY_MISSION_STATUSES as readonly string[]).includes(mission.status)) {
        throw new AppError('SUPPLY_MISSION_NOT_ACTIVE', { status: 409 });
      }
      if (mission.external_team) throw new AppError('EXTERNAL_TEAM_SELF_SUPPLIED', { status: 409, userMessage: 'Đội ngoài hệ thống tự lo vật tư nên không tạo yêu cầu hàng cho nhiệm vụ này.' });
      if(mission.is_routed && (mission.route_state!=='READY' || mission.next_stop_kind!=='WAREHOUSE')) throw new AppError('ROUTE_PICKUP_NOT_CURRENT',{status:409,userMessage:'Chỉ yêu cầu hàng khi kho là điểm tiếp theo và tuyến đã sẵn sàng.'});
      if (mission.is_routed && (!dto.warehouse_id || dto.warehouse_id !== mission.route_warehouse_id)) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409, userMessage: 'Vui lòng chọn đúng kho trong lịch trình.' });
      const targetIds = mission.supply_targets?.map(t => t.request_id) ?? [];
      if (mission.is_routed && (targetIds.length === 0 || new Set(targetIds).size !== targetIds.length ||
        mission.supply_targets?.some(target => target.request_id === mission.request_id && target.work_cycle !== mission.work_cycle) ||
        dto.lines.some(line => !line.request_id || !targetIds.includes(line.request_id)) ||
        targetIds.some(id => !dto.lines.some(line => line.request_id === id)))) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
      if (!mission.is_routed && dto.lines.some(line => line.request_id && line.request_id !== mission.request_id)) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
      const lineKeys = dto.lines.map(line => `${line.request_id ?? mission.request_id}:${line.item_id}`);
      if (new Set(lineKeys).size !== lineKeys.length) throw new AppError('SUPPLY_DUPLICATE_ITEM', { status: 400 });
      onBehalf = supplyActor(session.grants, session.userId, mission).onBehalf;
      // A routed mission may have completed its anchor SOS before reaching the warehouse.
      // Authorize the remaining supply targets, never a completed stop.
      const firstTarget = mission.is_routed ? mission.supply_targets?.[0] :
        { request_id: mission.request_id, work_cycle: mission.work_cycle };
      if (!firstTarget) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
      admission = await this.admission.admit(firstTarget.request_id, firstTarget.work_cycle, session.identityHeaders);
      targetAdmissions.set(firstTarget.request_id, admission);
      if (mission.is_routed) {
        for (const target of mission.supply_targets ?? []) {
          if (target.request_id !== firstTarget.request_id) {
            const admitted = await this.admission.admit(target.request_id, target.work_cycle, session.identityHeaders);
            if (admitted.campaign_id !== admission.campaign_id) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
            targetAdmissions.set(target.request_id, admitted);
          }
        }
      }
    } catch (error) {
      return this.idempotency.execute(this.dataSource, { ...idempotent, execute: async () => { throw error; }, replay });
    }

    return this.idempotency.execute(this.dataSource, {
      ...idempotent,
      databaseErrorMappings: {
        unique: {
          supply_request_live_mission_uq: 'SUPPLY_REQUEST_EXISTS',
          supply_request_live_code_uq: 'SUPPLY_CODE_BUSY',
        },
        check: { stock_balance_check: 'INSUFFICIENT_STOCK' },
      },
      execute: async (manager) => {
        await lockMissionSupply(manager, mission.id);
        const pickupMission = await this.missions.getMission(mission.id, undefined, true);
        assertPickupAllowed(pickupMission, [...targetAdmissions.keys()]);
        if (pickupMission.is_routed && (pickupMission.route_state !== 'READY' || pickupMission.next_stop_kind !== 'WAREHOUSE' ||
          pickupMission.route_warehouse_id !== dto.warehouse_id)) {
          throw new AppError('ROUTE_PICKUP_NOT_CURRENT', { status: 409,
            userMessage: 'Chỉ yêu cầu hàng khi kho trong phiếu là điểm tiếp theo và tuyến đã sẵn sàng.' });
        }
        const cycle = await lockCycle(manager, admission);
        const firstTarget = mission.is_routed ? mission.supply_targets?.[0] :
          { request_id: mission.request_id, work_cycle: mission.work_cycle };
        if (!firstTarget) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
        const cycles = new Map([[firstTarget.request_id, cycle]]);
        if (mission.is_routed) {
          for (const target of [...(mission.supply_targets ?? [])].sort((a,b) => a.request_id.localeCompare(b.request_id))) {
            if (target.request_id === firstTarget.request_id) continue;
            const admitted = targetAdmissions.get(target.request_id);
            if (!admitted) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
            cycles.set(target.request_id, await lockCycle(manager, admitted));
          }
        }
        // No row lock here: hand-over and cancel lock the request before the cycle, so locking it after the cycle could
        // deadlock. The partial unique index supply_request_live_mission_uq is the guard against a concurrent create.
        const open = await manager.query(
          "SELECT id FROM supply_request WHERE mission_id=$1 AND status='READY'",
          [mission.id],
        ) as Array<{ id: string }>;
        if (open[0]) throw new AppError('SUPPLY_REQUEST_EXISTS', { status: 409 });

        const items = await this.loadItems(manager, itemIds);
        const wanted: Array<WantedLine & { request_id: string; scale: number; quantity: string }> = dto.lines.map((line) => {
          const item = items.get(line.item_id);
          if (!item || item.status !== 'ACTIVE') throw new AppError('ITEM_NOT_ACTIVE', { status: 409 });
          const scale = Number(item.scale);
          const quantity = validateQuantity(line.quantity, scale);
          assertQuantityCap(quantity, scale, 1000);
          return { request_id: line.request_id ?? mission.request_id, item_id: line.item_id, units: quantityUnits(quantity, scale), scale, quantity };
        });

        const candidates = await loadWarehouseCandidates(manager, mission.campaign_id,
          new Map(wanted.map(line => [line.item_id, line.scale])), pickupMission.destination);
        const warehouse = mission.is_routed ? candidates.find(c => c.id === dto.warehouse_id) : chooseWarehouse(candidates, wanted);
        if (!warehouse) throw new AppError('SUPPLY_NO_STOCK', { status: 409 });

        const code = await this.freeCode(manager);
        const inserted = await manager.query(
          `INSERT INTO supply_request (mission_id,request_id,work_cycle,campaign_id,team_id,team_name,warehouse_id,pickup_code,
                                       requested_by,on_behalf,expires_at,routed_delivery,grouped)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp() + make_interval(hours => $11::int),$12,$13) RETURNING id`,
          [mission.id, firstTarget.request_id, firstTarget.work_cycle, cycle.campaign_id, mission.team_id, mission.team_name.trim() || 'Đội cứu hộ',
            warehouse.id, code, session.userId, onBehalf, SUPPLY_REQUEST_EXPIRY_HOURS, true, mission.is_routed === true],
        ) as Array<{ id: string }>;
        const id = inserted[0]?.id;
        if (!id) throw new AppError('INTERNAL_ERROR', { status: 500 });

        {
          for (const target of mission.is_routed ? mission.supply_targets ?? [] : [firstTarget]) await manager.query(
            'INSERT INTO supply_request_target (supply_request_id,request_id,work_cycle) VALUES ($1,$2,$3)',
            [id, target.request_id, target.work_cycle]);
        }
        const targetOrder = mission.supply_targets?.map(target => target.request_id) ?? [mission.request_id];
        const shares = allocateRouteStock(wanted, warehouse.free, targetOrder);
        for (const line of [...wanted].sort((left, right) =>
          targetOrder.indexOf(left.request_id) - targetOrder.indexOf(right.request_id) || left.item_id.localeCompare(right.item_id))) {
          const targetCycle = cycles.get(line.request_id);
          if (!targetCycle) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
          const needId = await this.confirmNeed(manager, targetCycle.id, line, session.userId, id, targetAdmissions.get(line.request_id)!, !onBehalf);
          const reserve = shares.get(line)!;
          const commitmentId = reserve > 0n
            ? await this.reserve(manager, needId, line.item_id, warehouse.id, decimalFromUnits(reserve, line.scale), session.userId)
            : null;
          await manager.query(
            `INSERT INTO supply_request_line (supply_request_id,item_id,relief_need_id,commitment_id,requested_quantity,reserved_quantity)
             VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric)`,
            [id, line.item_id, needId, commitmentId, line.quantity, decimalFromUnits(reserve, line.scale)],
          );
        }

        const row = await loadSupplyRequest(manager, id);
        await writeSupplyAudit(manager, session.userId, 'SUPPLY_REQUEST_CREATED', id, null, requestState(row),
          onBehalf ? 'Điều phối viên yêu cầu thay đội' : null);
        return { status: 201, value: teamView(row, await loadSupplyLines(manager, [id])), resource: { type: 'supply_request', id } };
      },
      replay,
    });
  }

  /** The warehouse hands the reserved goods to the team that shows the matching code. */
  async handOver(id: string, dto: HandOverSupplyRequestDto, request: SupplyRequestCommand): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const key = requireIdempotencyKey(request);
    const current = await loadSupplyRequest(this.dataSource, id);
    requireHandover(session.grants, current.campaign_id, current.warehouse_id);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.supply-requests.hand-over',
      key,
      requestHash: canonicalRequestHash({ id, dto }),
      databaseErrorMappings: { check: { stock_balance_check: 'INSUFFICIENT_STOCK' } },
      execute: async (manager) => {
        const locked = await loadSupplyRequest(manager, id, true);
        requireHandover(session.grants, locked.campaign_id, locked.warehouse_id);
        assertVersion(locked, dto.expected_version);
        if (locked.status !== 'READY') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        if (new Date(locked.expires_at).getTime() <= Date.now()) throw new AppError('SUPPLY_REQUEST_EXPIRED', { status: 409 });
        if (locked.pickup_code !== dto.pickup_code) throw new AppError('SUPPLY_CODE_MISMATCH', { status: 409 });

        const mission = await this.missions.getMission(locked.mission_id, undefined, true);
        const lines = await loadSupplyLines(manager, [id]);
        assertPickupAllowed(mission, lines.map(line => line.request_id));
        // Lock every target cycle, including a target with zero stock. SOS cancellation freezes that same cycle.
        const cycles = await manager.query(
          `SELECT c.state FROM fulfillment_cycle c WHERE EXISTS (
             SELECT 1 FROM supply_request_line l JOIN relief_need n ON n.id=l.relief_need_id
              WHERE l.supply_request_id=$1 AND n.cycle_id=c.id
           ) ORDER BY c.request_id,c.work_cycle FOR UPDATE`, [id],
        ) as Array<{ state: string }>;
        if (cycles.some((cycle) => cycle.state === 'FROZEN')) throw new AppError('CYCLE_FROZEN', { status: 409 });
        if (cycles.some((cycle) => cycle.state === 'SEALED')) throw new AppError('CYCLE_SEALED', { status: 409 });

        let issuedAny = false;
        for (const line of lines) {
          if (!line.commitment_id) continue;
          if (await this.issueLine(manager, locked, line, session.userId)) issuedAny = true;
        }
        if (!issuedAny) throw new AppError('SUPPLY_NOTHING_TO_HAND_OVER', { status: 409 });

        const updated = await manager.query(
          `UPDATE supply_request SET status='HANDED_OVER',handed_over_by=$2,handed_over_at=clock_timestamp(),
                  version=version+1,updated_at=clock_timestamp()
            WHERE id=$1 AND version=$3 AND status='READY' RETURNING id`,
          [id, session.userId, dto.expected_version],
        ) as Array<{ id: string }>;
        if (!updated[0]) throw new AppError('VERSION_CONFLICT', { status: 409 });
        const row = await loadSupplyRequest(manager, id);
        await writeSupplyAudit(manager, session.userId, 'SUPPLY_REQUEST_HANDED_OVER', id, requestState(locked), requestState(row));
        return { status: 200, value: warehouseQueueView(row, await loadSupplyLines(manager, [id])), resource: { type: 'supply_request', id } };
      },
      replay: async (manager, resource) => {
        if (resource?.type !== 'supply_request') throw new AppError('INTERNAL_ERROR', { status: 500 });
        const row = await loadSupplyRequest(manager, resource.id);
        requireHandover(session.grants, row.campaign_id, row.warehouse_id);
        return warehouseQueueView(row, await loadSupplyLines(manager, [row.id]));
      },
    });
  }

  /** The team or coordinator (team view) or the warehouse (queue view) cancels an open request. */
  async cancel(id: string, dto: CancelSupplyRequestDto, request: SupplyRequestCommand): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const key = requireIdempotencyKey(request);
    const current = await loadSupplyRequest(this.dataSource, id);
    let asWarehouse = false;
    try {
      requireHandover(session.grants, current.campaign_id, current.warehouse_id);
      asWarehouse = true;
    } catch {
      // Not warehouse staff: the caller must be the team leader or a coordinator of the mission.
    }
    if (!asWarehouse) supplyActor(session.grants, session.userId, await this.missions.getMission(current.mission_id));

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.supply-requests.cancel',
      key,
      requestHash: canonicalRequestHash({ id, dto }),
      execute: async (manager) => {
        const locked = await loadSupplyRequest(manager, id, true);
        assertVersion(locked, dto.expected_version);
        if (locked.status !== 'READY') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const row = await cancelReadySupply(manager, locked, session.userId, dto.reason.trim());
        const lines = await loadSupplyLines(manager, [id]);
        return { status: 200, value: asWarehouse ? warehouseQueueView(row, lines) : teamView(row, lines), resource: { type: 'supply_request', id } };
      },
      replay: async (manager, resource) => {
        if (resource?.type !== 'supply_request') throw new AppError('INTERNAL_ERROR', { status: 500 });
        const row = await loadSupplyRequest(manager, resource.id);
        const lines = await loadSupplyLines(manager, [row.id]);
        return asWarehouse ? warehouseQueueView(row, lines) : teamView(row, lines);
      },
    });
  }

  private async loadItems(manager: EntityManager, ids: readonly string[]): Promise<Map<string, ItemRow>> {
    const rows = await manager.query(
      `SELECT i.id,i.name,i.status,u.scale FROM item i JOIN unit u ON u.code=i.unit_code WHERE i.id=ANY($1::uuid[]) FOR SHARE OF i`,
      [ids],
    ) as ItemRow[];
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Active warehouses with their free stock for the requested items, tiered by the campaign assignment. */
  async deliver(id: string, dto: DeliverSupplyRequestDto, request: SupplyRequestCommand): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const current = await loadSupplyRequest(this.dataSource, id);
    const mission = await this.missions.getMission(current.mission_id, dto.request_id ?? current.request_id);
    supplyActor(session.grants, session.userId, mission);
    return this.idempotency.execute(this.dataSource, { scopeKey: `user:${session.userId}`, command: 'logistics.route-supply.deliver',
      key: requireIdempotencyKey(request), requestHash: canonicalRequestHash({ id, dto }), execute: async manager => {
        if (mission.is_routed ? mission.stop_status !== 'ON_SCENE' : !['ON_SCENE', 'COMPLETED'].includes(mission.status))
          throw new AppError('SUPPLY_MISSION_NOT_ACTIVE', { status: 409 });
        const row = await loadSupplyRequest(manager, id, true);
        assertVersion(row, dto.expected_version);
        if (!row.routed_delivery || row.status !== 'HANDED_OVER') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const targets = await manager.query('SELECT request_id,delivered_at FROM supply_request_target WHERE supply_request_id=$1 ORDER BY request_id FOR UPDATE', [id]) as Array<{ request_id: string; delivered_at: Date | null }>;
        const targetId = dto.request_id ?? (targets.length === 1 ? targets[0]?.request_id : null);
        if (!targetId || !targets.some(target => target.request_id === targetId)) throw new AppError('SUPPLY_TARGET_REQUIRED', { status: 409 });
        if (targets.some(target => target.request_id === targetId && target.delivered_at)) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const lines = await loadSupplyLines(manager, [id]);
        for (const line of lines.filter(line => line.request_id === targetId).sort((a, b) => a.relief_need_id.localeCompare(b.relief_need_id))) {
          if (!line.commitment_id) continue;
          const [cycle] = await manager.query(`SELECT c.state FROM fulfillment_cycle c JOIN relief_need n ON n.cycle_id=c.id WHERE n.id=$1 FOR UPDATE OF c`, [line.relief_need_id]);
          if (!cycle || cycle.state !== 'OPEN') throw new AppError(cycle?.state === 'SEALED' ? 'CYCLE_SEALED' : 'CYCLE_FROZEN', { status: 409 });
          await manager.query('SELECT id FROM relief_need WHERE id=$1 FOR UPDATE', [line.relief_need_id]);
          await manager.query('SELECT id FROM commitment WHERE id=$1 FOR UPDATE', [line.commitment_id]);
          await manager.query('UPDATE commitment SET delivered_quantity=issued_quantity-returned_quantity,version=version+1 WHERE id=$1', [line.commitment_id]);
          await manager.query(`UPDATE relief_need n SET status=CASE WHEN (SELECT coalesce(sum(cm.delivered_quantity),0) FROM commitment cm WHERE cm.relief_need_id=n.id)>=n.requested_quantity
            THEN 'FULFILLED' ELSE 'PARTIALLY_FULFILLED' END,version=version+1 WHERE n.id=$1 AND n.status<>'CANCELLED'`, [line.relief_need_id]);
        }
        await manager.query('UPDATE supply_request_target SET delivered_at=now() WHERE supply_request_id=$1 AND request_id=$2', [id,targetId]);
        await manager.query(`UPDATE supply_request SET delivered_at=CASE WHEN NOT EXISTS (
          SELECT 1 FROM supply_request_target WHERE supply_request_id=$1 AND delivered_at IS NULL
        ) THEN now() ELSE NULL END,version=version+1,updated_at=now() WHERE id=$1`, [id]);
        const updated = await loadSupplyRequest(manager, id);
        await writeSupplyAudit(manager, session.userId, 'SUPPLY_DELIVERED_AT_SOS', id, requestState(row), { ...requestState(updated), reason: dto.reason.trim(), request_id: targetId });
        return { status: 200, value: teamView(updated, await loadSupplyLines(manager, [id])), resource: { type: 'supply_request', id } };
      }, replay: async (manager, resource) => {
        const row = await loadSupplyRequest(manager, resource!.id);
        return teamView(row, await loadSupplyLines(manager, [row.id]));
      } });
  }

  /** A code not used by any open request. The partial unique index is the final guard against a concurrent pick. */
  private async freeCode(manager: EntityManager): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = newPickupCode();
      const used = await manager.query("SELECT 1 FROM supply_request WHERE pickup_code=$1 AND status='READY'", [code]) as unknown[];
      if (used.length === 0) return code;
    }
    throw new AppError('SUPPLY_CODE_BUSY', { status: 503, retryAfterSeconds: 1 });
  }

  /**
   * The team's request confirms the SOS need for the item: an estimate (AI or norm) becomes CONFIRMED, and the requested
   * quantity grows so that delivered + still reserved + this request fits. A missing need is created as CONFIRMED.
   */
  private async confirmNeed(
    manager: EntityManager,
    cycleId: string,
    line: WantedLine & { scale: number; quantity: string },
    actorId: string,
    supplyRequestId: string,
    facts: CapFacts,
    confirmedByLeader: boolean,
  ): Promise<string> {
    const rows = await manager.query(
      `SELECT id,item_id,requested_quantity::text,status,source,version,
              COALESCE(estimate_basis->>'estimated_quantity',CASE WHEN source='ESTIMATED' THEN original_quantity::text END)
                AS estimated_quantity FROM relief_need
        WHERE cycle_id=$1 AND item_id=$2 AND status<>'CANCELLED' FOR UPDATE`,
      [cycleId, line.item_id],
    ) as NeedLockRow[];
    const need = rows[0];
    await assertNeedQuantityCap(manager, line.item_id, line.quantity, facts, need?.estimated_quantity);
    if (!need) {
      const inserted = await manager.query(
        `INSERT INTO relief_need (cycle_id,item_id,original_quantity,requested_quantity,source)
         VALUES ($1,$2,$3::numeric,$3::numeric,'CONFIRMED') RETURNING id`,
        [cycleId, line.item_id, line.quantity],
      ) as Array<{ id: string }>;
      const id = inserted[0]?.id;
      if (!id) throw new AppError('INTERNAL_ERROR', { status: 500 });
      await writeNeedAudit(manager, actorId, 'NEED_REQUESTED_BY_TEAM', id, null, await readNeed(manager, id), `supply_request:${supplyRequestId}`);
      return id;
    }

    const totals = await this.commitmentTotals(manager, need.id, line.scale);
    const requested = quantityUnits(need.requested_quantity, line.scale);
    const floor = totals.delivered + totals.reserved + totals.unsettled + line.units;
    // A leader confirms the remaining quantity, not a partial draw against an estimate.
    // Retain all previously delivered, held and outstanding issues in the cycle total.
    const next = confirmedByLeader || floor > requested ? floor : requested;
    if (next > requested) await assertNeedQuantityCap(manager, line.item_id, decimalFromUnits(next, line.scale), facts, need.estimated_quantity,
      totals.delivered + totals.reserved + totals.unsettled);
    if (next === requested && need.source !== 'ESTIMATED') return need.id;
    const before = await readNeed(manager, need.id);
    await manager.query(
      `UPDATE relief_need SET requested_quantity=$2::numeric,source='CONFIRMED',status=$3,version=version+1 WHERE id=$1`,
      [need.id, decimalFromUnits(next, line.scale), needStatus(totals.delivered, next)],
    );
    await writeNeedAudit(manager, actorId, 'NEED_REQUESTED_BY_TEAM', need.id, before, await readNeed(manager, need.id), `supply_request:${supplyRequestId}`);
    return need.id;
  }

  private async commitmentTotals(manager: EntityManager, needId: string, scale: number): Promise<CommitmentTotals> {
    const rows = await manager.query(
      `SELECT quantity::text,released_quantity::text,issued_quantity::text,delivered_quantity::text,returned_quantity::text
         FROM commitment WHERE relief_need_id=$1 ORDER BY id FOR UPDATE`,
      [needId],
    ) as Array<{ quantity: string; released_quantity: string; issued_quantity: string; delivered_quantity: string; returned_quantity: string }>;
    return rows.reduce<CommitmentTotals>((sum, row) => ({
      delivered: sum.delivered + quantityUnits(row.delivered_quantity, scale),
      unsettled: sum.unsettled + quantityUnits(row.issued_quantity, scale) - quantityUnits(row.delivered_quantity, scale) - quantityUnits(row.returned_quantity ?? '0', scale),
      reserved: sum.reserved + quantityUnits(row.quantity, scale) - quantityUnits(row.released_quantity, scale) -
        quantityUnits(row.issued_quantity, scale),
    }), { delivered: 0n, reserved: 0n, unsettled: 0n });
  }

  /** Reserves stock for one need at the chosen warehouse (commitment + RESERVE movement, the same shape as before). */
  private async reserve(
    manager: EntityManager,
    needId: string,
    itemId: string,
    warehouseId: string,
    quantity: string,
    actorId: string,
  ): Promise<string> {
    const balances = await manager.query(
      `SELECT b.id,(b.on_hand-b.reserved)::text AS available,($3::numeric)::text AS wanted,i.name,u.display_name AS unit,
              w.name AS warehouse,($3::numeric>b.on_hand-b.reserved) AS short
         FROM item i JOIN unit u ON u.code=i.unit_code JOIN warehouse w ON w.id=$1
         LEFT JOIN stock_balance b ON b.warehouse_id=w.id AND b.item_id=i.id WHERE i.id=$2`,
      [warehouseId, itemId, quantity],
    ) as Array<{ id: string | null; available: string | null; wanted: string; name: string; unit: string; warehouse: string; short: boolean | null }>;
    const balance = balances[0];
    // Say what the warehouse still has, so the team can lower the request or choose another warehouse.
    if (!balance?.id || balance.short) {
      const available = trimQuantity(balance?.available ?? '0');
      throw new AppError('INSUFFICIENT_STOCK', { status: 409, details: { item_id: itemId, available },
        userMessage: balance
          ? `${balance.warehouse} chỉ còn ${available} ${balance.unit} ${balance.name} sẵn sàng cấp, không đủ ${trimQuantity(balance.wanted)} ${balance.unit} đội yêu cầu. Hãy giảm số lượng hoặc báo điều phối chọn kho khác.`
          : 'Kho không còn đủ hàng sẵn sàng cấp cho yêu cầu này.' });
    }
    const balanceId = balance.id;
    const inserted = await manager.query(
      `INSERT INTO commitment (relief_need_id,item_id,warehouse_id,quantity,created_by_user_id)
       VALUES ($1,$2,$3,$4::numeric,$5) RETURNING id`,
      [needId, itemId, warehouseId, quantity, actorId],
    ) as Array<{ id: string }>;
    const id = inserted[0]?.id;
    if (!id) throw new AppError('INTERNAL_ERROR', { status: 500 });
    await manager.query(
      `INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,commitment_id,operation_ref,actor_user_id)
       VALUES ($1,'RESERVE',0,$2::numeric,$3,$4,$5)`,
      [balanceId, quantity, id, `COMMITMENT_RESERVE:${id}`, actorId],
    );
    return id;
  }

  /**
   * Issues the still-reserved part of one line and counts it as delivered: the team takes the goods straight to the
   * people of the SOS on legacy slips. The caller locks the cycles before this locks the need and commitment.
   */
  private async issueLine(
    manager: EntityManager,
    request: SupplyRequestRow,
    line: { relief_need_id: string; commitment_id: string | null; unit_scale: number | string },
    actorId: string,
  ): Promise<boolean> {
    const needs = await manager.query(
      'SELECT requested_quantity::text,status FROM relief_need WHERE id=$1 FOR UPDATE',
      [line.relief_need_id],
    ) as Array<{ requested_quantity: string; status: string }>;
    const need = needs[0];
    if (!need) throw new AppError('INTERNAL_ERROR', { status: 500 });
    const commitments = await manager.query(
      `SELECT id,warehouse_id,item_id,quantity::text,released_quantity::text,issued_quantity::text
         FROM commitment WHERE id=$1 FOR UPDATE`,
      [line.commitment_id],
    ) as Array<{ id: string; warehouse_id: string; item_id: string; quantity: string; released_quantity: string; issued_quantity: string }>;
    const commitment = commitments[0];
    if (!commitment || commitment.warehouse_id !== request.warehouse_id) throw new AppError('INTERNAL_ERROR', { status: 500 });
    const scale = Number(line.unit_scale);
    const remaining = quantityUnits(commitment.quantity, scale) - quantityUnits(commitment.released_quantity, scale) -
      quantityUnits(commitment.issued_quantity, scale);
    // A coordinator may have reduced or cancelled the need meanwhile, which released part of the reservation.
    if (remaining <= 0n || need.status === 'CANCELLED') return false;
    const quantity = decimalFromUnits(remaining, scale);
    const balances = await manager.query(
      'SELECT id FROM stock_balance WHERE warehouse_id=$1 AND item_id=$2',
      [commitment.warehouse_id, commitment.item_id],
    ) as Array<{ id: string }>;
    if (!balances[0]) throw new AppError('INTERNAL_ERROR', { status: 500 });
    await manager.query(
      `INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,commitment_id,operation_ref,actor_user_id)
       VALUES ($1,'ISSUE',-$2::numeric,-$2::numeric,$3,$4,$5)`,
      [balances[0].id, quantity, commitment.id, `SUPPLY_ISSUE:${request.id}:${commitment.id}`, actorId],
    );
    await manager.query(
      `UPDATE commitment SET issued_quantity=issued_quantity+$2::numeric,delivered_quantity=delivered_quantity+CASE WHEN $3 THEN 0 ELSE $2::numeric END,
              version=version+1 WHERE id=$1`,
      [commitment.id, quantity, request.routed_delivery === true],
    );
    const delivered = await manager.query(
      'SELECT COALESCE(SUM(delivered_quantity),0)::text AS delivered FROM commitment WHERE relief_need_id=$1',
      [line.relief_need_id],
    ) as Array<{ delivered: string }>;
    const status = needStatus(quantityUnits(delivered[0]?.delivered ?? '0', scale), quantityUnits(need.requested_quantity, scale));
    if (status !== need.status) {
      await manager.query('UPDATE relief_need SET status=$2,version=version+1 WHERE id=$1', [line.relief_need_id, status]);
    }
    return true;
  }
}

function assertPickupAllowed(mission: ResponseMission, requestIds: readonly string[]): void {
  if (!(SUPPLY_MISSION_STATUSES as readonly string[]).includes(mission.status)) {
    throw new AppError('SUPPLY_MISSION_NOT_ACTIVE', { status: 409 });
  }
  if (requestIds.some(id => mission.blocked_pickup_request_ids?.includes(id))) {
    throw new AppError('STATE_TRANSITION_INVALID', { status: 409,
      userMessage: 'SOS trong phiếu đang kết thúc hoặc đã hủy. Vui lòng kiểm tra lại phiếu.' });
  }
}

function assertVersion(row: SupplyRequestRow, expected: number): void {
  if (Number(row.version) !== expected) {
    throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(row.version) } });
  }
}
