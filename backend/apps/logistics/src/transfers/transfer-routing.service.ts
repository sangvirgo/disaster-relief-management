import { loadWarehouseInput, readReplenishmentParameters } from '../supply-gaps/replenishment-input';
import { calculateWarehouseGaps } from '../supply-gaps/supply-gap.calculator';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { decimalFromUnits, quantityUnits, trimTrailingFractionZeros } from '../common/quantity';
import { AppError } from '@c48/technical/errors/errors';
import { LogisticsIdentityService } from '../auth/logistics-identity.service';

export interface Team {
  id: string;
  name: string;
  leader_name: string | null;
  phone: string | null;
  vehicle_plate: string | null;
}
type Warehouse = {
  id: string;
  name: string;
  distance_km: number | null;
  affected: boolean;
  stock: Record<string, string>;
  mapped: boolean;
  coords: string | null;
  destination: string | null;
};

type Demand = { item_id: string; quantity: string };

// All stock balances use numeric(18,3). Compute at the ledger precision, without floating point.
export function rankSources(rows: Warehouse[], road: Map<string, number>, lines: Demand[]) {
  const remaining = new Map(lines.map(line => [line.item_id, quantityUnits(line.quantity, 3)]));
  const ranked = rows
    .map((row) => {
      const reason = row.affected
        ? 'Trong vùng chiến dịch đang hoạt động'
        : !Object.keys(row.stock).length
          ? 'Không còn vật phẩm cần cấp'
          : !row.mapped
            ? 'Chưa có vị trí kho'
            : road.get(row.id) === Infinity
              ? 'Không tìm thấy đường đi'
              : undefined;
      const km = road.get(row.id);
      return {
        id: row.id,
        name: row.name,
        stock: row.stock,
        eligible: !reason,
        reason,
        distance_km: km !== undefined && Number.isFinite(km) ? km : row.distance_km,
        approximate: !Number.isFinite(km),
      };
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity) ||
        a.id.localeCompare(b.id),
    );
  return ranked.map(({ stock, ...source }) => ({
    ...source,
    lines: lines.map(({ item_id }) => {
      const available = trimTrailingFractionZeros(stock[item_id] ?? '0');
      const free = source.eligible ? quantityUnits(available, 3) : 0n;
      const outstanding = remaining.get(item_id)!;
      const take = free < outstanding ? free : outstanding;
      remaining.set(item_id, outstanding - take);
      return { item_id, available, suggested: trimTrailingFractionZeros(decimalFromUnits(take, 3)) };
    }),
  }));
}

@Injectable()
export class TransferRoutingService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly auth: LogisticsIdentityService,
  ) {}

  async sources(destinationId: string, lines: Demand[], manager?: EntityManager) {
    const db = manager ?? this.db.manager;
    // Active campaign footprints are operational exclusion areas, not live weather polygons.
    const rows: Warehouse[] = await db.query(
      `SELECT w.id,w.name,
        ST_X(w.location::geometry)||','||ST_Y(w.location::geometry) coords,
        ST_X(d.location::geometry)||','||ST_Y(d.location::geometry) destination,
        w.location IS NOT NULL AS mapped, ST_Distance(w.location,d.location)/1000 AS distance_km,
        EXISTS(SELECT 1 FROM campaign_area_snapshot s WHERE s.status='ACTIVE'
          AND ST_DWithin(s.center,w.location,s.radius_m)) affected,
        COALESCE((SELECT jsonb_object_agg(b.item_id,(b.on_hand-b.reserved)::text)
          FROM stock_balance b JOIN item i ON i.id=b.item_id AND i.status='ACTIVE'
          WHERE b.warehouse_id=w.id AND b.item_id=ANY($2::uuid[]) AND b.on_hand>b.reserved),'{}'::jsonb) stock
      FROM warehouse w JOIN warehouse d ON d.id=$1
      WHERE w.status='ACTIVE' AND w.id<>d.id ORDER BY w.id`,
      [destinationId, lines.map(l=>l.item_id)],
    );
    // A source gives only its spare stock: available minus its own unmet demand and its own max-min minimum level.
    const policy = await readReplenishmentParameters(db);
    const now = new Date();
    const itemIds = lines.map(line => line.item_id);
    for (const row of rows) {
      if (!Object.keys(row.stock).length) continue;
      const input = await loadWarehouseInput(db, row.id, policy, now, itemIds);
      const { positions } = calculateWarehouseGaps(input);
      const capped: Record<string, string> = {};
      for (const [itemId, available] of Object.entries(row.stock)) {
        const scale = input.items.find(item => item.item_id === itemId)?.scale ?? 3;
        const spare = positions.get(itemId)?.spare ?? quantityUnits(available, scale);
        const free = quantityUnits(available, scale);
        const give = spare < free ? spare : free;
        if (give > 0n) capped[itemId] = decimalFromUnits(give, scale);
      }
      row.stock = capped;
    }
    const candidates = rows.filter(r => r.mapped && Object.keys(r.stock).length && !r.affected && r.destination);
    return rankSources(rows, await this.distances(candidates), lines);
  }

  private async distances(rows: Warehouse[]) {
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

  private async call<T>(suffix: string, method = 'GET', body?: object): Promise<T> {
    const token = await this.auth.serviceToken('response');
    const base = process.env.RESPONSE_BASE_URL || 'http://response-api:3002';
    const reply = await fetch(base + '/api/v1/response/internal/transfer-duty' + suffix, {
      method,
      headers: { authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (reply?.status === 409) throw new AppError('TEAM_BUSY', { status: 409, userMessage: 'Đội đã có nhiệm vụ hoặc không còn sẵn sàng.' });
    if (!reply?.ok)
      throw new AppError('SUPPLY_PLAN_UNAVAILABLE', {
        status: 503,
        userMessage: 'Chưa kết nối được với dịch vụ điều phối đội. Vui lòng thử lại.',
      });
    return (await reply.json()) as T;
  }
  async teams(warehouseId: string) {
    const [origin] = await this.db.query('SELECT ST_X(location::geometry) lon,ST_Y(location::geometry) lat FROM warehouse WHERE id=$1', [
      warehouseId,
    ]);
    return this.call<Team[]>('/candidates', 'POST', origin ?? {});
  }
  teamForLeader(userId: string) {
    return this.call<string[]>('/leader/' + encodeURIComponent(userId));
  }
  assign(id: string, teamId: string) {
    return this.call<Team>('/' + teamId + '/' + id + '/assign', 'POST');
  }
  async release(id: string, teamId: string) {
    await this.call('/' + teamId + '/' + id + '/release', 'POST');
  }
}
