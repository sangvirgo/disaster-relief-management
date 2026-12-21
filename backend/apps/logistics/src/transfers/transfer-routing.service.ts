import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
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
  stocked: boolean;
  mapped: boolean;
  coords: string;
  destination: string;
};

export function rankSources(rows: Warehouse[], road: Map<string, number>) {
  return rows
    .map((row) => {
      const reason = row.affected
        ? 'Trong vùng chiến dịch đang hoạt động'
        : !row.stocked
          ? 'Không đủ tồn khả dụng'
          : !row.mapped
            ? 'Chưa có vị trí kho'
            : road.get(row.id) === Infinity
              ? 'Không tìm thấy đường đi'
              : undefined;
      const km = road.get(row.id);
      return {
        id: row.id,
        name: row.name,
        eligible: !reason,
        reason,
        distance_km: km !== undefined && Number.isFinite(km) ? km : row.distance_km,
        approximate: !Number.isFinite(km),
      };
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        Number(a.approximate) - Number(b.approximate) ||
        (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity) ||
        a.id.localeCompare(b.id),
    );
}

@Injectable()
export class TransferRoutingService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly auth: LogisticsIdentityService,
  ) {}

  async sources(destinationId: string, lines: { item_id: string; quantity: string }[]) {
    // Active campaign footprints are operational exclusion areas, not live weather polygons.
    const rows: Warehouse[] = await this.db.query(
      `SELECT w.id,w.name,
        ST_X(w.location::geometry)||','||ST_Y(w.location::geometry) coords,
        ST_X(d.location::geometry)||','||ST_Y(d.location::geometry) destination,
        w.location IS NOT NULL AS mapped, ST_Distance(w.location,d.location)/1000 AS distance_km,
        EXISTS(SELECT 1 FROM campaign_area_snapshot s WHERE s.status='ACTIVE'
          AND ST_DWithin(s.center,w.location,s.radius_m)) affected,
        NOT EXISTS(SELECT 1 FROM jsonb_to_recordset($2::jsonb) l(item_id uuid,quantity numeric)
          LEFT JOIN stock_balance b ON b.warehouse_id=w.id AND b.item_id=l.item_id
          WHERE COALESCE(b.on_hand-b.reserved,0)<l.quantity) stocked
      FROM warehouse w JOIN warehouse d ON d.id=$1
      WHERE w.status='ACTIVE' AND w.id<>d.id ORDER BY w.id`,
      [destinationId, JSON.stringify(lines)],
    );
    return rankSources(rows, await this.distances(rows.filter((r) => r.mapped && r.stocked && !r.affected && r.destination)));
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
