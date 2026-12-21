import type { EntityManager } from 'typeorm';
import { decimalFromUnits, quantityUnits } from '../common/quantity';
import { floodSeason, nearestArea } from './hazard-areas';
import type { ItemScale, NeedFact, NeedSource, StockFact, PledgeFact, WarehouseGapInput } from './supply-gap.calculator';
import type { ReplenishmentPolicy, SourceLocation } from './replenishment';
import { calculatePosition, positionSnapshot, rankReplenishmentSources, splitReplenishment } from './replenishment';
import { calculateWarehouseGaps } from './supply-gap.calculator';

type Queryable = Pick<EntityManager, 'query'>;

export interface ParameterRow extends ReplenishmentPolicy {
  updated_by: string | null;
  updated_at: Date;
}

export async function readReplenishmentParameters(db: Queryable, lock = false): Promise<ParameterRow> {
  const [row] = await db.query('SELECT min_days,max_days,history_days,season_factor::text,version,updated_by,updated_at'
    + ' FROM replenishment_parameter WHERE id=1' + (lock ? ' FOR UPDATE' : '')) as ParameterRow[];
  return row!;
}

export async function sourceLocations(db: Queryable, destination: string): Promise<SourceLocation[]> {
  return db.query(`
    SELECT w.id,w.name,w.status='ACTIVE' AS active,w.location IS NOT NULL AS mapped,
           ST_X(w.location::geometry)||','||ST_Y(w.location::geometry) AS coords,
           ST_X(d.location::geometry)||','||ST_Y(d.location::geometry) AS destination,
           ST_Distance(w.location,d.location)/1000 AS distance_km,
           EXISTS (SELECT 1 FROM campaign_area_snapshot s WHERE s.status='ACTIVE'
                   AND ST_DWithin(s.center,w.location,s.radius_m)) AS affected
      FROM warehouse w CROSS JOIN warehouse d WHERE d.id=$1 AND w.id<>d.id ORDER BY w.id
  `, [destination]) as Promise<SourceLocation[]>;
}

// Whole catalog units, independent of display names. Never apply a bottle count to litres.
const reserveByTypeAndUnit = new Map([
  ['NUOC_UONG:CHAI', 100], ['QUAN_AO:CAI', 30], ['LUONG_THUC:GOI', 100],
  ['CHAN_MEN:CAI', 20], ['Y_TE:CAI', 10],
]);

type CatalogUnit = { item_type_code: string; unit_code: string };

export function reserveFloor(item: CatalogUnit, scale: number): bigint {
  const units = reserveByTypeAndUnit.get(item.item_type_code + ':' + item.unit_code) ?? 1;
  return quantityUnits(String(units), scale);
}

interface NeedRow extends CatalogUnit {
  campaign_id: string;
  item_id: string;
  source: NeedSource;
  requested: string;
  item_name: string;
  scale: number | string;
}

interface StockRow extends CatalogUnit {
  warehouse_id: string;
  item_id: string;
  on_hand: string;
  reserved: string;
}

interface PledgeRow {
  item_id: string;
  target_quantity: string;
  received: string;
}

export async function loadWarehouseInput(
  manager: Queryable, warehouseId: string, policy: ReplenishmentPolicy, now: Date, onlyItems?: string[],
): Promise<WarehouseGapInput> {
  const [warehouse] = await manager.query(
    'SELECT status,ST_Y(location::geometry) AS lat,ST_X(location::geometry) AS lon FROM warehouse WHERE id=$1', [warehouseId],
  ) as Array<{ status: string; lat: number | null; lon: number | null }>;
  const empty = { warehouse_id: warehouseId, primary_campaign_ids: [], items: [], needs: [], stock: [], pledges: [], backups: [], policy };
  if (warehouse?.status !== 'ACTIVE') return empty;
  const needRows = await manager.query(`
    WITH primary_campaign AS (
      SELECT cw.campaign_id FROM campaign_warehouse cw JOIN campaign_area_snapshot s USING (campaign_id)
       WHERE cw.warehouse_id=$1 AND cw.role='PRIMARY' AND s.status IN ('ACTIVE','PAUSED')
    ), shortfall AS (
      SELECT l.relief_need_id,SUM(l.requested_quantity-l.reserved_quantity) AS quantity
        FROM supply_request s JOIN supply_request_line l ON l.supply_request_id=s.id
       WHERE s.warehouse_id=$1 AND s.status IN ('READY','HANDED_OVER') AND l.requested_quantity>l.reserved_quantity
       GROUP BY l.relief_need_id
    )
    SELECT COALESCE(fc.campaign_id::text,'') AS campaign_id,rn.item_id,rn.source,
           GREATEST(CASE WHEN pc.campaign_id IS NOT NULL THEN rn.requested_quantity-
             COALESCE((SELECT SUM(c.quantity-c.released_quantity) FROM commitment c WHERE c.relief_need_id=rn.id),0) END,
             sf.quantity,0)::text AS requested,
           i.name AS item_name,i.item_type_code,i.unit_code,u.scale
      FROM relief_need rn JOIN fulfillment_cycle fc ON fc.id=rn.cycle_id
      JOIN item i ON i.id=rn.item_id JOIN unit u ON u.code=i.unit_code
      LEFT JOIN primary_campaign pc ON pc.campaign_id=fc.campaign_id
      LEFT JOIN shortfall sf ON sf.relief_need_id=rn.id
     WHERE i.status='ACTIVE' AND fc.state='OPEN' AND rn.status IN ('OPEN','PARTIALLY_FULFILLED')
       AND (pc.campaign_id IS NOT NULL OR sf.relief_need_id IS NOT NULL)
       AND ($2::uuid[] IS NULL OR rn.item_id=ANY($2::uuid[]))
  `, [warehouseId, onlyItems ?? null]) as NeedRow[];
  const items = new Map<string, ItemScale>();
  const needs: NeedFact[] = needRows.map(row => {
    const scale = Number(row.scale);
    items.set(row.item_id, { item_id: row.item_id, scale, reserveFloor: reserveFloor(row, scale), name: row.item_name });
    return { campaign_id: row.campaign_id, item_id: row.item_id, source: row.source,
      requested: quantityUnits(row.requested, scale), committed: 0n };
  });
  const stockRows = await manager.query(`
    SELECT b.warehouse_id,b.item_id,b.on_hand::text,b.reserved::text,i.name,i.item_type_code,i.unit_code,u.scale,
           GREATEST(0,COALESCE((SELECT -SUM(m.delta_on_hand) FROM stock_movement m
              WHERE m.balance_id=b.id AND m.movement_type IN ('ISSUE','RETURN')
                AND m.created_at >= $3::timestamptz - ($4::int * interval '1 day')
                AND m.created_at <= $3::timestamptz),0))::text AS consumption
      FROM stock_balance b JOIN item i ON i.id=b.item_id JOIN unit u ON u.code=i.unit_code
     WHERE b.warehouse_id=$1 AND i.status='ACTIVE' AND ($2::uuid[] IS NULL OR b.item_id=ANY($2::uuid[]))
  `, [warehouseId, onlyItems ?? null, now, policy.history_days]) as Array<StockRow & { name: string; scale: number; consumption: string }>;
  const consumption = new Map<string, bigint>();
  for (const row of stockRows) {
    const scale = Number(row.scale);
    items.set(row.item_id, { item_id: row.item_id, scale, reserveFloor: reserveFloor(row, scale), name: row.name });
    consumption.set(row.item_id, quantityUnits(row.consumption, scale));
  }
  const itemIds = [...items.keys()];
  if (!itemIds.length) return empty;

  const stock: StockFact[] = stockRows.map((row) => {
    const scale = items.get(row.item_id)!.scale;
    return {
      warehouse_id: row.warehouse_id,
      item_id: row.item_id,
      on_hand: quantityUnits(row.on_hand, scale),
      reserved: quantityUnits(row.reserved, scale),
    };
  });

  // Remaining pledge = target minus what the drive has already received at its intake warehouse. Received stock is
  // already in on_hand, so only the unreceived part is added on top of stock (no double count). Drives count when OPEN,
  // or when a gap accepted them and they are still DRAFT or PAUSED (so the same gap is not suggested again).
  const pledgeRows = await manager.query(
    `SELECT di.item_id, di.target_quantity::text AS target_quantity,
            COALESCE((SELECT SUM(sm.delta_on_hand)
                        FROM donation_delivery dd
                        JOIN donation_receipt r ON r.delivery_id=dd.id
                        JOIN stock_movement sm ON sm.receipt_id=r.id AND sm.movement_type IN ('RECEIPT','RECEIPT_HELD_RELEASE')
                        JOIN stock_balance sb ON sb.id=sm.balance_id
                       WHERE dd.drive_id=d.id AND sb.item_id=di.item_id AND sb.warehouse_id=d.intake_warehouse_id),0)::text AS received
       FROM drive_item di
       JOIN donation_drive d ON d.id=di.drive_id
      WHERE d.intake_warehouse_id=$1 AND di.item_id = ANY($2::uuid[])
        AND (d.status='OPEN' OR (d.status IN ('DRAFT','PAUSED') AND EXISTS (
              SELECT 1 FROM supply_gap g WHERE g.drive_id=d.id AND g.status='ACCEPTED')))`,
    [warehouseId, itemIds],
  ) as PledgeRow[];
  const pledges: PledgeFact[] = pledgeRows.map((row) => {
    const scale = items.get(row.item_id)!.scale;
    const remaining = quantityUnits(row.target_quantity, scale) - quantityUnits(row.received, scale);
    return { warehouse_id: warehouseId, item_id: row.item_id, remaining: remaining > 0n ? remaining : 0n };
  });


  const transferRows = await manager.query(`
    SELECT l.item_id,SUM(COALESCE(l.issued_quantity,l.quantity))::text AS quantity
      FROM stock_transfer_line l JOIN stock_transfer t ON t.id=l.transfer_id
     WHERE t.destination_warehouse_id=$1 AND l.item_id=ANY($2::uuid[])
       AND t.status IN ('REQUESTED','SELECTED','RESERVED','ASSIGNED','ACCEPTED','PICKED_UP','IN_TRANSIT','ARRIVED')
     GROUP BY l.item_id
  `, [warehouseId, itemIds]) as Array<{ item_id: string; quantity: string }>;
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
  const inSeason = warehouse.lat !== null && warehouse.lon !== null
    && floodSeason(nearestArea(warehouse.lat, warehouse.lon).basin, date).soon;

  return {
    ...empty, primary_campaign_ids: [...new Set(needs.map(row => row.campaign_id))],
    items: [...items.values()], needs, stock, pledges, consumption, in_season: inSeason,
    transfers: new Map(transferRows.map(row => [row.item_id, quantityUnits(row.quantity, items.get(row.item_id)!.scale)])),
  };
}

export async function roadDistances(rows: SourceLocation[]) {
  const road = new Map<string, number>();
  const local = process.env.C48_TRANSFER_LOCAL_ROUTER;
  if (!local || !/^http:\/\/(localhost|127\.0\.0\.1|host\.docker\.internal|osrm)(:\d+)?$/.test(local)) return road;
  try {
    for (let i = 0; i < rows.length; i += 80) {
      const group = rows.slice(i, i + 80);
      const coords = [...group.map((r) => r.coords), group[0]!.destination].join(';');
      const res = await fetch(local + '/table/v1/driving/' + coords + '?annotations=distance&destinations=' + group.length, {
        signal: AbortSignal.timeout(2500),
        redirect: 'error',
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { code: string; distances: (number | null)[][] };
      if (data.code !== 'Ok' || data.distances.length !== group.length + 1) throw new Error();
      group.forEach((r, j) => {
        const m = data.distances[j]![0];
        if (m !== null && (typeof m !== 'number' || m < 0)) throw new Error();
        road.set(r.id, m === null ? Infinity : m / 1000);
      });
    }
  } catch {
    road.clear();
  }
  return road;
}

export async function buildWarehousePlans(db: Queryable, warehouseId: string, now: Date, onlyItems?: string[]) {
  const row = await readReplenishmentParameters(db);
  const policy: ReplenishmentPolicy = {
    min_days: row.min_days, max_days: row.max_days, history_days: row.history_days,
    season_factor: row.season_factor, version: row.version,
  };
  const local = calculateWarehouseGaps(await loadWarehouseInput(db, warehouseId, policy, now, onlyItems));
  if (!local.gaps.length) return [];
  const locations = await sourceLocations(db, warehouseId);
  const itemIds = local.gaps.map(gap => gap.item_id);
  const sources: Array<{ location: SourceLocation; positions: typeof local.positions }> = [];
  for (const location of locations) {
    const input = await loadWarehouseInput(db, location.id, policy, now, itemIds);
    sources.push({ location, positions: calculateWarehouseGaps(input).positions });
  }
  const road = await roadDistances(sources.filter(({ location, positions }) => location.active && !location.affected
    && location.mapped && location.destination && [...positions.values()].some(position => position.spare > 0n))
    .map(({ location }) => location));
  return local.gaps.map(gap => {
    const ranked = rankReplenishmentSources(sources.map(({ location, positions }) => {
      const position = positions.get(gap.item_id) ?? calculatePosition(0n, 0n, 0n, 0n, 0n, false, policy);
      return { ...location, spare: position.spare, position };
    }), road);
    const chosen = ranked.find(source => source.eligible);
    const { transfer, drive } = splitReplenishment(gap.gap, chosen?.spare ?? 0n);
    const decimal = (units: bigint) => decimalFromUnits(units, gap.scale);
    const plan = {
      ...positionSnapshot(local.positions.get(gap.item_id)!, gap.scale), parameters: policy,
      candidates: ranked.map(({ id, name, distance_km, approximate, spare, eligible, reason, position }) => ({
        id, name, distance_km, approximate, spare: decimal(spare), eligible, reason,
        available: decimal(position.available), incoming: decimal(position.pledges + position.transfers),
        demand: decimal(position.demand), min: decimal(position.min), keep: decimal(position.demand + position.min),
        free_after_transfer: decimal(position.available - (id === chosen?.id ? transfer : 0n)),
      })),
      chosen_source_id: chosen?.id ?? null, transfer_qty: decimal(transfer), drive_qty: decimal(drive),
    };
    const backupIds = ranked.filter(source => source.eligible && source.spare >= gap.gap).map(source => source.id);
    return { gap: { ...gap, backup_warehouse_ids: backupIds,
      reason_codes: backupIds.length ? [...gap.reason_codes, 'BACKUP_STOCK_AVAILABLE' as const] : gap.reason_codes }, plan };
  });
}

export type ReplenishmentPlan = Awaited<ReturnType<typeof buildWarehousePlans>>[number]['plan'];
