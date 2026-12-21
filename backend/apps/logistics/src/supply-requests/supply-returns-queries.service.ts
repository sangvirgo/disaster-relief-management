import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { hasPermission } from '@c48/identity-contracts/permissions';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { decimalFromUnits, quantityUnits } from '../common/quantity';
import { SupplyReturnQueueQueryDto } from './supply-requests.dto';

@Injectable()
export class SupplyReturnsQueriesService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly sessions: LogisticsSessionService) {}

  /** Warehouse staff see only team, warehouse and goods; no SOS details or pickup code. */
  async queue(query: SupplyReturnQueueQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const system = hasPermission(session.grants, 'SUPPLY_REQUEST_HANDOVER', { campaignId: null });
    const campaignIds = [...new Set(session.grants.flatMap((grant) => grant.scope_type === 'CAMPAIGN' && grant.campaign_id &&
      hasPermission(session.grants, 'SUPPLY_REQUEST_HANDOVER', { campaignId: grant.campaign_id }) ? [grant.campaign_id] : []))];
    const local = session.grants.find(g => g.role_code === 'WAREHOUSE_STAFF' && g.scope_type === 'WAREHOUSE')?.warehouse_id;
    if (!system && !local && !campaignIds.length) throw new AppError('FORBIDDEN', { status: 403 });
    const filters = { route: 'logistics.supply-returns', warehouse_id: query.warehouse_id ?? null,
      actor: session.userId, campaigns: system ? null : campaignIds };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    if (cursor && (cursor.sort.length !== 1 || typeof cursor.sort[0] !== 'string')) throw new AppError('CURSOR_INVALID', { status: 400 });
    const values: unknown[] = [];
    const where = ["r.status='REQUESTED'"];
    if (!system && local) where.push('s.warehouse_id=$' + values.push(local));
    else if (!system) { values.push(campaignIds); where.push(`s.campaign_id=ANY($${values.length}::uuid[])`); }
    if (query.warehouse_id) { values.push(query.warehouse_id); where.push(`s.warehouse_id=$${values.length}::uuid`); }
    if (cursor) {
      values.push(cursor.sort[0], cursor.id);
      where.push(`(r.requested_at,r.id)>($${values.length - 1}::timestamptz,$${values.length}::uuid)`);
    }
    const limit = query.limit ?? 20;
    values.push(limit + 1);
    const rows = await this.db.query(
      `SELECT r.id,r.supply_request_id,r.version,r.requested_at,
              to_char(r.requested_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_requested_at,
              s.team_name,s.warehouse_id,w.name AS warehouse_name
         FROM supply_return r JOIN supply_request s ON s.id=r.supply_request_id
         JOIN warehouse w ON w.id=s.warehouse_id
        WHERE ${where.join(' AND ')} ORDER BY r.requested_at,r.id LIMIT $${values.length}`, values,
    ) as Array<{ id: string; supply_request_id: string; version: number; requested_at: Date;
      cursor_requested_at: string; team_name: string; warehouse_id: string; warehouse_name: string }>;
    const page = rows.slice(0, limit);
    const lines = page.length ? await this.db.query(
      `SELECT r.id AS return_id,i.id AS item_id,i.name AS item_name,u.display_name AS unit_name,u.scale,
              COALESCE(SUM(cm.issued_quantity-cm.delivered_quantity-cm.returned_quantity),0)::text AS quantity
         FROM supply_return r JOIN supply_request_line l ON l.supply_request_id=r.supply_request_id
         JOIN relief_need n ON n.id=l.relief_need_id JOIN fulfillment_cycle c ON c.id=n.cycle_id AND c.request_id=r.request_id
         JOIN commitment cm ON cm.id=l.commitment_id JOIN item i ON i.id=cm.item_id JOIN unit u ON u.code=i.unit_code
        WHERE r.id=ANY($1::uuid[]) GROUP BY r.id,i.id,u.code ORDER BY r.id,i.name`, [page.map((row) => row.id)],
    ) as Array<{ return_id: string; item_id: string; item_name: string; unit_name: string; scale: number; quantity: string }> : [];
    const last = page.at(-1);
    return { items: page.map((row) => ({ id: row.id, team_name: row.team_name,
      warehouse: { id: row.warehouse_id, name: row.warehouse_name },
      requested_at: new Date(row.requested_at).toISOString(), version: Number(row.version),
      lines: lines.filter((line) => line.return_id === row.id && Number(line.quantity) > 0).map((line) => ({
        item_id: line.item_id, item_name: line.item_name, unit_name: line.unit_name,
        quantity: decimalFromUnits(quantityUnits(line.quantity, Number(line.scale)), Number(line.scale)),
      })) })), more: rows.length > limit,
      ...(rows.length > limit && last ? { cursor: encodeKeysetCursor([last.cursor_requested_at], last.id, filters) } : {}) };
  }
}
