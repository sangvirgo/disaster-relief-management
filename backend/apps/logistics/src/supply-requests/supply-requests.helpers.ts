import { randomInt } from 'node:crypto';
import type { Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { grantPermissions, hasPermission, isSubCoordinatorGrant, type Grant } from '@c48/identity-contracts/permissions';
import { decimalFromUnits, quantityUnits } from '../common/quantity';
import { readNeed, writeNeedAudit } from '../needs/needs.helpers';
import type { MissionDestination, ResponseMission } from '../integrations/response/response-mission.client';
import type { SupplyRequestStatus } from './supply-requests.dto';

export type SupplyRequestCommand = Request & { idempotencyKey?: string };

/** Mission statuses for which a team may ask for goods: the team accepted the mission and it is still running. */
export const SUPPLY_MISSION_STATUSES = ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'] as const;
/** A READY request that nobody collects within this window expires and releases its reservation. */
export const SUPPLY_REQUEST_EXPIRY_HOURS = 6;

export interface SupplyRequestRow {
  grouped?: boolean;
  routed_delivery?: boolean;
  delivered_at?: Date | string | null;
  id: string;
  mission_id: string;
  request_id: string;
  work_cycle: number | string;
  campaign_id: string | null;
  team_id: string;
  team_name: string;
  warehouse_id: string;
  warehouse_name: string;
  warehouse_address: string | null;
  warehouse_lat: number | string | null;
  warehouse_lng: number | string | null;
  status: SupplyRequestStatus;
  pickup_code: string;
  requested_by: string;
  on_behalf: boolean;
  expires_at: Date | string;
  handed_over_by: string | null;
  handed_over_at: Date | string | null;
  cancelled_by: string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  version: number | string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface SupplyLineRow {
  request_id: string;
  target_delivered_at: Date | string | null;
  supply_request_id: string;
  item_id: string;
  item_name: string;
  unit_code: string;
  unit_name: string;
  unit_scale: number | string;
  relief_need_id: string;
  commitment_id: string | null;
  requested_quantity: string;
  reserved_quantity: string;
}

export const supplyRequestSelect = `SELECT s.routed_delivery,s.grouped,s.delivered_at,s.id,s.mission_id,s.request_id,s.work_cycle,s.campaign_id,s.team_id,s.team_name,s.warehouse_id,
    w.name AS warehouse_name,w.address_note AS warehouse_address,
    ST_Y(w.location::geometry)::float8 AS warehouse_lat,ST_X(w.location::geometry)::float8 AS warehouse_lng,
    s.status,s.pickup_code,s.requested_by,s.on_behalf,s.expires_at,s.handed_over_by,s.handed_over_at,
    s.cancelled_by,s.cancelled_at,s.cancel_reason,s.version,s.created_at,s.updated_at
  FROM supply_request s JOIN warehouse w ON w.id=s.warehouse_id`;

export const supplyLineSelect = `SELECT l.supply_request_id,c.request_id,t.delivered_at AS target_delivered_at,l.item_id,i.name AS item_name,i.unit_code,u.display_name AS unit_name,u.scale AS unit_scale,
    l.relief_need_id,l.commitment_id,l.requested_quantity::text,l.reserved_quantity::text
  FROM supply_request_line l JOIN relief_need n ON n.id=l.relief_need_id JOIN fulfillment_cycle c ON c.id=n.cycle_id
    LEFT JOIN supply_request_target t ON t.supply_request_id=l.supply_request_id AND t.request_id=c.request_id
    JOIN item i ON i.id=l.item_id JOIN unit u ON u.code=i.unit_code`;

export function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/**
 * Who may ask for goods for a mission, or cancel the open request: a leader of the mission's team (with the volunteer
 * permission), or a coordinator whose grant covers the mission's campaign, acting on behalf of the team.
 */
export function supplyActor(grants: readonly Grant[], userId: string, mission: ResponseMission): { onBehalf: boolean } {
  if (mission.leader_user_ids.includes(userId) && hasPermission(grants, 'SUPPLY_REQUEST_CREATE', { campaignId: mission.campaign_id })) {
    return { onBehalf: false };
  }
  const coordinator = grants.some((grant) => grant.role_code === 'COORDINATOR' &&
    grantPermissions(grant).includes('SUPPLY_REQUEST_CREATE') &&
    (grant.scope_type === 'SYSTEM' ? !grant.campaign_id : Boolean(mission.campaign_id) && grant.campaign_id === mission.campaign_id));
  if (coordinator || (grants.some(isSubCoordinatorGrant) && mission.engaged_user_ids?.includes(userId))) return { onBehalf: true };
  throw new AppError('FORBIDDEN', { status: 403 });
}

/** Warehouse staff hand over goods; a campaign grant covers only that campaign's requests. */
export function requireHandover(grants: readonly Grant[], campaignId: string | null, warehouseId?: string): void {
  if (!hasPermission(grants, 'SUPPLY_REQUEST_HANDOVER', { campaignId, warehouseId })) throw new AppError('FORBIDDEN', { status: 403 });
}

export function newPickupCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function needStatus(delivered: bigint, requested: bigint): 'OPEN' | 'PARTIALLY_FULFILLED' | 'FULFILLED' {
  if (delivered >= requested) return 'FULFILLED';
  return delivered === 0n ? 'OPEN' : 'PARTIALLY_FULFILLED';
}

/** One candidate warehouse with its free stock (on hand minus reserved) per requested item, in stock units. */
export interface WarehouseCandidate {
  id: string;
  name: string;
  /** 0 = campaign PRIMARY, 1 = campaign BACKUP, 2 = any other active warehouse. */
  tier: 0 | 1 | 2;
  free: Map<string, bigint>;
  distance_m?: number | null;
  service_radius_m?: number | null;
  location?: MissionDestination | null;
}

export async function loadWarehouseCandidates(
  db: DataSource | EntityManager,
  campaignId: string | null,
  itemScales: ReadonlyMap<string, number>,
  destination?: MissionDestination,
  maxDistanceM?: number,
): Promise<WarehouseCandidate[]> {
  if (!itemScales.size) return [];
  const rows = await db.query(
    `SELECT w.id,w.name,cw.role,sb.item_id,(sb.on_hand-sb.reserved)::text AS free,w.service_radius_m,
            ST_Distance(w.location,destination.location) AS distance_m,
            ST_Y(w.location::geometry) AS latitude,ST_X(w.location::geometry) AS longitude
       FROM warehouse w
       CROSS JOIN (SELECT ST_SetSRID(ST_MakePoint($3::float8,$4::float8),4326)::geography AS location) destination
       LEFT JOIN campaign_warehouse cw ON cw.warehouse_id=w.id AND cw.campaign_id=$1::uuid
       JOIN stock_balance sb ON sb.warehouse_id=w.id AND sb.item_id=ANY($2::uuid[]) AND sb.on_hand>sb.reserved
      WHERE w.status='ACTIVE' AND ($5::float8 IS NULL OR ST_DWithin(w.location,destination.location,$5::float8))
      ORDER BY w.id,sb.item_id`,
    [campaignId, [...itemScales.keys()], destination?.longitude ?? null, destination?.latitude ?? null, maxDistanceM ?? null],
  ) as Array<{
    id: string; name: string; role: 'PRIMARY' | 'BACKUP' | null; item_id: string; free: string;
    service_radius_m: number | null; distance_m: number | null; latitude: number | null; longitude: number | null;
  }>;
  const candidates = new Map<string, WarehouseCandidate>();
  for (const row of rows) {
    const scale = itemScales.get(row.item_id);
    if (scale === undefined) continue;
    const candidate: WarehouseCandidate = candidates.get(row.id) ?? {
      id: row.id,
      name: row.name,
      tier: row.role === 'PRIMARY' ? 0 : row.role === 'BACKUP' ? 1 : 2,
      free: new Map<string, bigint>(),
      distance_m: row.distance_m,
      service_radius_m: row.service_radius_m,
      location: row.latitude == null || row.longitude == null ? null : { latitude: row.latitude, longitude: row.longitude },
    };
    candidate.free.set(row.item_id, quantityUnits(row.free, scale));
    candidates.set(row.id, candidate);
  }
  return [...candidates.values()];
}

export interface WantedLine {
  item_id: string;
  units: bigint;
}

/** Share of the requested lines a warehouse can cover, in parts per million (each line weighs the same). */
export function coverage(candidate: WarehouseCandidate, lines: readonly WantedLine[]): number {
  if (lines.length === 0) return 0;
  let total = 0;
  for (const line of lines) {
    const free = candidate.free.get(line.item_id) ?? 0n;
    const covered = free >= line.units ? line.units : free > 0n ? free : 0n;
    total += Number((covered * 1_000_000n) / line.units);
  }
  return Math.floor(total / lines.length);
}

/**
 * Picks one stocked warehouse. Within service range, prioritize stock coverage. Outside it, prioritize proximity.
 * With no measured distance, fall back to the campaign warehouse preference.
 */
export function chooseWarehouse(candidates: readonly WarehouseCandidate[], lines: readonly WantedLine[]): WarehouseCandidate | null {
  const ranked = candidates
    .map((candidate) => {
      const { distance_m, service_radius_m } = candidate;
      const coversDestination = distance_m != null && service_radius_m != null && distance_m <= service_radius_m;
      return { candidate, score: coverage(candidate, lines), rangeRank: coversDestination ? 0 : distance_m != null ? 1 : 2 };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => {
      const distanceOrder = (left.candidate.distance_m ?? 0) - (right.candidate.distance_m ?? 0);
      const coverageOrder = right.score - left.score;
      const campaignOrder = Number(left.candidate.tier === 2) - Number(right.candidate.tier === 2);
      const orderWithinRange = left.rangeRank === 0 ? coverageOrder || distanceOrder :
        left.rangeRank === 1 ? distanceOrder || coverageOrder : campaignOrder || coverageOrder;
      return left.rangeRank - right.rangeRank || orderWithinRange || left.candidate.tier - right.candidate.tier ||
        left.candidate.name.localeCompare(right.candidate.name, 'vi') || left.candidate.id.localeCompare(right.candidate.id);
    });
  return ranked[0]?.candidate ?? null;
}

function lineView(line: SupplyLineRow): Record<string, unknown> {
  const scale = Number(line.unit_scale);
  const requested = quantityUnits(line.requested_quantity, scale);
  const reserved = quantityUnits(line.reserved_quantity, scale);
  return {
    request_id: line.request_id,
    delivered_at: iso(line.target_delivered_at ?? null),
    item_id: line.item_id,
    item_name: line.item_name,
    unit_code: line.unit_code,
    unit_name: line.unit_name,
    requested_quantity: decimalFromUnits(requested, scale),
    reserved_quantity: decimalFromUnits(reserved, scale),
    shortfall_quantity: decimalFromUnits(requested > reserved ? requested - reserved : 0n, scale),
  };
}

function warehouseView(row: SupplyRequestRow): Record<string, unknown> {
  return {
    id: row.warehouse_id,
    name: row.warehouse_name,
    address_note: row.warehouse_address,
    location: row.warehouse_lat === null || row.warehouse_lng === null
      ? null
      : { lat: Number(row.warehouse_lat), lng: Number(row.warehouse_lng) },
  };
}

/** The team's view (leader, members through the coordinator, coordinator): includes the pickup code and the mission. */
export function teamView(row: SupplyRequestRow, lines: readonly SupplyLineRow[]): Record<string, unknown> {
  return {
    request_id: row.request_id,
    routed_delivery: row.routed_delivery === true,
    delivered_at: row.delivered_at ? iso(row.delivered_at) : null,
    id: row.id,
    mission_id: row.mission_id,
    team_id: row.team_id,
    team_name: row.team_name,
    status: row.status,
    pickup_code: row.status === 'READY' ? row.pickup_code : null,
    on_behalf: row.on_behalf,
    warehouse: warehouseView(row),
    expires_at: iso(row.expires_at),
    handed_over_at: iso(row.handed_over_at),
    cancelled_at: iso(row.cancelled_at),
    cancel_reason: row.cancel_reason,
    version: Number(row.version),
    created_at: iso(row.created_at),
    lines: lines.map(lineView),
    has_shortfall: lines.some((line) => quantityUnits(line.reserved_quantity, Number(line.unit_scale)) <
      quantityUnits(line.requested_quantity, Number(line.unit_scale))),
  };
}

/**
 * The warehouse view. It names the team and the goods only: no SOS, mission, request, location, people or pickup code.
 * Only reserved quantities are shown, because only they wait on the shelf.
 */
export function warehouseQueueView(row: SupplyRequestRow, lines: readonly SupplyLineRow[]): Record<string, unknown> {
  const grouped = new Map<string, { line: SupplyLineRow; units: bigint }>();
  for (const line of lines) {
    const units = quantityUnits(line.reserved_quantity, Number(line.unit_scale));
    if (units <= 0n) continue;
    const previous = grouped.get(line.item_id);
    grouped.set(line.item_id, { line, units: (previous?.units ?? 0n) + units });
  }
  return {
    id: row.id,
    team_name: row.team_name,
    status: row.status,
    warehouse: { id: row.warehouse_id, name: row.warehouse_name },
    expires_at: iso(row.expires_at),
    handed_over_at: iso(row.handed_over_at),
    cancelled_at: iso(row.cancelled_at),
    version: Number(row.version),
    created_at: iso(row.created_at),
    lines: [...grouped.values()]
      .map(({line,units}) => {
        const scale = Number(line.unit_scale);
        return {
          item_id: line.item_id,
          item_name: line.item_name,
          unit_code: line.unit_code,
          unit_name: line.unit_name,
          quantity: decimalFromUnits(units, scale),
        };
      }),
  };
}

export function requestState(row: Pick<SupplyRequestRow, 'status' | 'version' | 'warehouse_id'>): Record<string, unknown> {
  return { status: row.status, version: Number(row.version), warehouse_id: row.warehouse_id };
}

export async function writeSupplyAudit(
  manager: Pick<EntityManager, 'query'>,
  actorId: string | null,
  action: string,
  id: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  reason: string | null = null,
): Promise<void> {
  await manager.query(
    `INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state,reason)
     VALUES ($1,$2,'supply_request',$3,$4::jsonb,$5::jsonb,$6)`,
    [actorId, action, id, before ? JSON.stringify(before) : null, JSON.stringify(after), reason],
  );
}

/** Serializes creation with the pickup-state snapshot taken under the Response mission write lock. */
export async function lockMissionSupply(manager: Pick<EntityManager, 'query'>, missionId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`mission-supply:${missionId}`]);
}

export async function loadSupplyRequest(manager: Pick<EntityManager, 'query'>, id: string, lock = false): Promise<SupplyRequestRow> {
  if (lock) await manager.query('SELECT id FROM supply_request WHERE id=$1 FOR UPDATE', [id]);
  const rows = await manager.query(`${supplyRequestSelect} WHERE s.id=$1`, [id]) as SupplyRequestRow[];
  if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
  return rows[0];
}

export async function loadSupplyLines(manager: Pick<EntityManager, 'query'>, ids: readonly string[]): Promise<SupplyLineRow[]> {
  if (ids.length === 0) return [];
  return await manager.query(
    `${supplyLineSelect} WHERE l.supply_request_id=ANY($1::uuid[]) ORDER BY l.supply_request_id,i.name,l.item_id`,
    [ids],
  ) as SupplyLineRow[];
}

/**
 * Releases the unissued part of every reservation on the request (cancel and expiry). Locks cycle, then need, then
 * commitment, the same order as the need commands. Movements are attributed to `actorId`.
 */
/** Undo only the need confirmation made by this request, if nobody changed or used that need afterward. */
export async function restoreSupplyNeeds(
  manager: Pick<EntityManager, 'query'>,
  lines: readonly SupplyLineRow[],
  actorId: string | null,
  supplyRequestId: string,
): Promise<void> {
  for (const needId of new Set(lines.map((line) => line.relief_need_id))) {
    const [audit] = await manager.query(
      `SELECT action,reason,before_state,after_state FROM audit_log
        WHERE entity_type='relief_need' AND entity_id=$1 ORDER BY id DESC LIMIT 1`, [needId],
    ) as Array<{ action: string; reason: string | null; before_state: Record<string, unknown> | null; after_state: Record<string, unknown> }>;
    if (audit?.action !== 'NEED_REQUESTED_BY_TEAM' || audit.reason !== `supply_request:${supplyRequestId}`) continue;
    const [current] = await manager.query(
      `SELECT requested_quantity::text,version,status FROM relief_need WHERE id=$1 FOR UPDATE`, [needId],
    ) as Array<{ requested_quantity: string; version: number; status: string }>;
    if (!current || current.status === 'CANCELLED' || Number(current.version) !== Number(audit.after_state.version)) continue;
    const [other] = await manager.query(
      `SELECT 1 FROM supply_request_line line JOIN supply_request request ON request.id=line.supply_request_id
        WHERE line.relief_need_id=$1 AND request.id<>$2 AND request.status IN ('READY','HANDED_OVER') LIMIT 1`,
      [needId, supplyRequestId],
    ) as unknown[];
    const [used] = await manager.query(
      `SELECT 1 FROM commitment WHERE relief_need_id=$1
        AND (issued_quantity>returned_quantity OR delivered_quantity>0) LIMIT 1`, [needId],
    ) as unknown[];
    if (other || used) continue;
    const before = await readNeed(manager, needId);
    const original = audit.before_state;
    if (original) {
      await manager.query(
        `UPDATE relief_need SET requested_quantity=$2::numeric,source=$3,status=$4,version=version+1 WHERE id=$1`,
        [needId, original.requested_quantity, original.source, original.status],
      );
    } else {
      await manager.query(
        `UPDATE relief_need SET status='CANCELLED',cancelled_remaining=requested_quantity,version=version+1 WHERE id=$1`,
        [needId],
      );
    }
    await writeNeedAudit(manager, actorId, original ? 'NEED_REDUCED' : 'NEED_CANCELLED', needId, before,
      await readNeed(manager, needId), 'Phiếu yêu cầu hàng đã hủy hoặc hết hạn.');
  }
}

export async function releaseSupplyReservations(
  manager: Pick<EntityManager, 'query'>,
  lines: readonly SupplyLineRow[],
  actorId: string,
  supplyRequestId: string,
): Promise<void> {
  for (const line of lines) {
    if (!line.commitment_id) continue;
    await manager.query(
      `SELECT c.id FROM relief_need n JOIN fulfillment_cycle c ON c.id=n.cycle_id WHERE n.id=$1 FOR UPDATE OF c`,
      [line.relief_need_id],
    );
    await manager.query('SELECT id FROM relief_need WHERE id=$1 FOR UPDATE', [line.relief_need_id]);
    const rows = await manager.query(
      `SELECT id,warehouse_id,item_id,quantity::text,released_quantity::text,issued_quantity::text
         FROM commitment WHERE id=$1 FOR UPDATE`,
      [line.commitment_id],
    ) as Array<{ id: string; warehouse_id: string; item_id: string; quantity: string; released_quantity: string; issued_quantity: string }>;
    const commitment = rows[0];
    if (!commitment) throw new AppError('INTERNAL_ERROR', { status: 500 });
    const scale = Number(line.unit_scale);
    const remaining = quantityUnits(commitment.quantity, scale) - quantityUnits(commitment.released_quantity, scale) -
      quantityUnits(commitment.issued_quantity, scale);
    if (remaining <= 0n) continue;
    const quantity = decimalFromUnits(remaining, scale);
    await manager.query(
      'UPDATE commitment SET released_quantity=released_quantity+$2::numeric,version=version+1 WHERE id=$1',
      [commitment.id, quantity],
    );
    const balances = await manager.query(
      'SELECT id FROM stock_balance WHERE warehouse_id=$1 AND item_id=$2',
      [commitment.warehouse_id, commitment.item_id],
    ) as Array<{ id: string }>;
    if (!balances[0]) throw new AppError('INTERNAL_ERROR', { status: 500 });
    await manager.query(
      `INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,commitment_id,operation_ref,actor_user_id)
       VALUES ($1,'RELEASE',0,-$2::numeric,$3,$4,$5)`,
      [balances[0].id, quantity, commitment.id, `SUPPLY_RELEASE:${supplyRequestId}:${commitment.id}`, actorId],
    );
  }
}

/** The caller holds the supply row lock. Cancel the shared code and roll back all unissued reservations. */
export async function cancelReadySupply(
  manager: Pick<EntityManager, 'query'>,
  row: SupplyRequestRow,
  actorId: string,
  reason: string,
): Promise<SupplyRequestRow> {
  const lines = await loadSupplyLines(manager, [row.id]);
  await releaseSupplyReservations(manager, lines, actorId, row.id);
  await manager.query(
    `UPDATE supply_request SET status='CANCELLED',cancelled_by=$2,cancelled_at=clock_timestamp(),cancel_reason=$3,
            version=version+1,updated_at=clock_timestamp() WHERE id=$1`,
    [row.id, actorId, reason],
  );
  await restoreSupplyNeeds(manager, lines, actorId, row.id);
  const updated = await loadSupplyRequest(manager, row.id);
  await writeSupplyAudit(manager, actorId, 'SUPPLY_REQUEST_CANCELLED', row.id, requestState(row), requestState(updated), reason);
  return updated;
}

/** Keep the active code and move only the cancelled target's lines into pickup history. The caller locks the slip. */
export async function cancelReadySupplyTarget(
  manager: Pick<EntityManager, 'query'>, row: SupplyRequestRow, actorId: string, requestId: string, workCycle: number,
): Promise<void> {
  const reason = 'SOS của phiếu lấy hàng đã bị hủy.';
  if (!row.grouped) {
    await cancelReadySupply(manager, row, actorId, reason);
    return;
  }
  const lines = await loadSupplyLines(manager, [row.id]);
  const cancelled = lines.filter(line => line.request_id === requestId);
  if (!cancelled.length) return;
  if (cancelled.length === lines.length) {
    await cancelReadySupply(manager, row, actorId, reason);
    return;
  }

  await releaseSupplyReservations(manager, cancelled, actorId, row.id);
  await restoreSupplyNeeds(manager, cancelled, actorId, row.id);
  const [history] = await manager.query(
    `INSERT INTO supply_request (mission_id,request_id,work_cycle,campaign_id,team_id,team_name,warehouse_id,
        status,pickup_code,requested_by,on_behalf,expires_at,cancelled_by,cancelled_at,cancel_reason,
        routed_delivery,grouped,created_at)
     SELECT mission_id,$2,$3,campaign_id,team_id,team_name,warehouse_id,'CANCELLED',pickup_code,requested_by,
        on_behalf,expires_at,$4,clock_timestamp(),$5,routed_delivery,grouped,created_at
       FROM supply_request WHERE id=$1 RETURNING id`,
    [row.id, requestId, workCycle, actorId, reason],
  ) as Array<{ id: string }>;
  if (!history) throw new AppError('INTERNAL_ERROR', { status: 500 });
  await manager.query(
    'UPDATE supply_request_line SET supply_request_id=$2 WHERE supply_request_id=$1 AND relief_need_id=ANY($3::uuid[])',
    [row.id, history.id, cancelled.map(line => line.relief_need_id)],
  );
  await manager.query(
    'UPDATE supply_request_target SET supply_request_id=$2 WHERE supply_request_id=$1 AND request_id=$3 AND work_cycle=$4',
    [row.id, history.id, requestId, workCycle],
  );
  await manager.query(
    `UPDATE supply_request SET version=version+1,updated_at=clock_timestamp(),
            (request_id,work_cycle)=(SELECT t.request_id,t.work_cycle FROM supply_request_target t
               WHERE t.supply_request_id=$1 ORDER BY (t.request_id=supply_request.request_id) DESC,t.request_id LIMIT 1)
      WHERE id=$1`, [row.id],
  );
  await writeSupplyAudit(manager, actorId, 'SUPPLY_TARGET_CANCELLED', row.id, requestState(row),
    { ...requestState(row), version: Number(row.version) + 1, request_id: requestId, cancelled_supply_id: history.id }, reason);
}
