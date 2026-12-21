import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { isSupplyNeedPrefilled } from '@c48/technical/text/supply-need-prefill';
import { hasPermission } from '@c48/identity-contracts/permissions';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { decimalFromUnits, quantityUnits } from '../common/quantity';
import { LogisticsResponseMissionClient, ResponseMission } from '../integrations/response/response-mission.client';
import { MissionSupplyQueryDto, SupplyQueueQueryDto } from './supply-requests.dto';
import {
  loadSupplyLines, supplyActor, SupplyRequestRow, supplyRequestSelect, teamView, warehouseQueueView,
  chooseWarehouse, loadWarehouseCandidates,
} from './supply-requests.helpers';
import { searchPattern } from '@c48/technical/pagination/search';
import type { ExtractionSource } from '../need-extraction/need-extraction.types';

interface SuggestionRow {
  relief_need_id: string;
  item_id: string;
  item_name: string;
  unit_code: string;
  unit_name: string;
  unit_scale: number | string;
  source: 'DECLARED' | 'ESTIMATED' | 'CONFIRMED';
  category: string | null;
  extraction_source: ExtractionSource | null;
  requested_quantity: string;
  delivered: string;
  reserved: string;
  unsettled: string;
}

/** Read side of supply requests: the team's mission view, the AI/norm suggestion and the warehouse queue. */
@Injectable()
export class SupplyRequestsQueriesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: LogisticsSessionService,
    private readonly missions: LogisticsResponseMissionClient,
  ) {}

  /** Every request of one mission, newest first. Team members may read it to show the pickup code at the warehouse. */
  async forMission(query: MissionSupplyQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const mission = await this.missions.getMission(query.mission_id, query.request_id);
    this.requireMissionReader(session.grants, session.userId, mission);
    const filters = { route: 'mission-supply', mission: mission.id, actor: session.userId };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    if (cursor && (cursor.sort.length !== 1 || typeof cursor.sort[0] !== 'string')) throw new AppError('CURSOR_INVALID', { status: 400 });
    const limit = query.limit ?? 20;
    const select = supplyRequestSelect.replace('SELECT ', `SELECT to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,`);
    const all = await this.dataSource.query(
      `${select} WHERE s.mission_id=$1 AND ($2::timestamptz IS NULL OR (s.created_at,s.id)<($2::timestamptz,$3::uuid)) ORDER BY s.created_at DESC,s.id DESC LIMIT $4`,
      [mission.id, cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1],
    ) as Array<SupplyRequestRow & { cursor_created_at: string }>;
    const rows = all.slice(0, limit);
    const lines = await loadSupplyLines(this.dataSource, rows.map((row) => row.id));
    const returns = rows.length ? await this.dataSource.query(
      `SELECT supply_request_id,request_id,status,requested_at,confirmed_at FROM supply_return
        WHERE supply_request_id=ANY($1::uuid[]) ORDER BY requested_at,id`, [rows.map((row) => row.id)],
    ) as Array<{ supply_request_id: string; request_id: string; status: string; requested_at: Date; confirmed_at: Date | null }> : [];
    return {
      items: rows.map((row) => ({ ...teamView(row, lines.filter((line) => line.supply_request_id === row.id)),
        returns: returns.filter((entry) => entry.supply_request_id === row.id).map((entry) => ({
          request_id: entry.request_id, status: entry.status, requested_at: new Date(entry.requested_at).toISOString(),
          confirmed_at: entry.confirmed_at ? new Date(entry.confirmed_at).toISOString() : null,
        })) })),
      can_request: this.canRequest(session.grants, session.userId, mission),
      can_settle: this.canSettle(session.grants, session.userId, mission),
      more: all.length > limit,
      ...(all.length > limit && rows.at(-1) ? { cursor: encodeKeysetCursor([rows.at(-1)!.cursor_created_at], rows.at(-1)!.id, filters) } : {}),
    };
  }

  /**
   * Start suggested quantities from stated or confirmed needs. Other live needs remain editable at zero.
   */
  async suggestion(query: MissionSupplyQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const mission = await this.missions.getMission(query.mission_id, query.request_id, false, true);
    this.requireMissionReader(session.grants, session.userId, mission);
    const rows = await this.dataSource.query(
      `SELECT n.id AS relief_need_id,n.item_id,i.name AS item_name,i.unit_code,u.display_name AS unit_name,u.scale AS unit_scale,
              n.source,n.estimate_basis->>'category' AS category,n.estimate_basis->'extraction'->>'source' AS extraction_source,
              n.requested_quantity::text,
              COALESCE(SUM(cm.delivered_quantity),0)::text AS delivered,
              COALESCE(SUM(cm.quantity-cm.released_quantity-cm.issued_quantity),0)::text AS reserved,
              COALESCE(SUM(cm.issued_quantity-cm.delivered_quantity-cm.returned_quantity),0)::text AS unsettled
         FROM fulfillment_cycle c JOIN relief_need n ON n.cycle_id=c.id
         JOIN item i ON i.id=n.item_id JOIN unit u ON u.code=i.unit_code
         LEFT JOIN commitment cm ON cm.relief_need_id=n.id
        WHERE c.request_id=$1 AND c.work_cycle=$2 AND n.status IN ('OPEN','PARTIALLY_FULFILLED') AND i.status='ACTIVE'
        GROUP BY n.id,i.id,u.code
        ORDER BY i.name,n.item_id`,
      [mission.request_id, mission.work_cycle],
    ) as SuggestionRow[];
    const statedCategories = mission.supply_categories ?? [];
    const lines = rows.flatMap((row) => {
      const scale = Number(row.unit_scale);
      const open = quantityUnits(row.requested_quantity, scale) - quantityUnits(row.delivered, scale) - quantityUnits(row.reserved, scale) - quantityUnits(row.unsettled, scale);
      if (open <= 0n) return [];
      const prefill = isSupplyNeedPrefilled(row.source, row.extraction_source, row.category, statedCategories);
      const perRequestLimit = 1000n * 10n ** BigInt(scale);
      return [{
        item_id: row.item_id,
        item_name: row.item_name,
        unit_code: row.unit_code,
        unit_name: row.unit_name,
        quantity: prefill ? decimalFromUnits(open > perRequestLimit ? perRequestLimit : open, scale) : '0',
        basis: row.source === 'ESTIMATED' ? (row.extraction_source === 'GEMINI' ? 'AI_TEXT' : 'NORM') : 'CONFIRMED',
      }];
    });
    const scales = new Map(rows.map(row => [row.item_id, Number(row.unit_scale)]));
    const wanted = lines.filter(line => line.quantity !== '0')
      .map(line => ({ item_id: line.item_id, units: quantityUnits(line.quantity, scales.get(line.item_id)!) }));
    // Routed forms edit the API lines directly. The normal default catalog options stay selectable without making
    // estimated need records for goods the citizen never named.
    if (mission.is_routed) {
      const optional = await this.dataSource.query(
        `SELECT DISTINCT i.id AS item_id,i.name AS item_name,i.unit_code,u.display_name AS unit_name
           FROM need_norm n JOIN item i ON i.id=n.default_item_id JOIN unit u ON u.code=i.unit_code
          WHERE n.active AND n.in_default_bundle AND i.status='ACTIVE' AND NOT (i.id=ANY($1::uuid[]))
          ORDER BY item_name,item_id`,
        [rows.map(row => row.item_id)],
      ) as Array<Pick<SuggestionRow, 'item_id' | 'item_name' | 'unit_code' | 'unit_name'>>;
      lines.push(...optional.map(item => ({ ...item, quantity: '0', basis: 'NORM' })));
    }
    const candidates = await loadWarehouseCandidates(this.dataSource, mission.campaign_id,
      new Map(wanted.map(line => [line.item_id, scales.get(line.item_id)!])), mission.destination);
    const warehouse = mission.is_routed ? candidates.find(candidate => candidate.id === mission.route_warehouse_id) :
      chooseWarehouse(candidates, wanted);
    return { mission_id: mission.id, lines, warehouse_preview: warehouse ? { id: warehouse.id, name: warehouse.name } : null };
  }

  /**
   * The warehouse queue. Rows carry the team name and goods only. A SYSTEM grant sees every warehouse; a campaign grant
   * sees requests of its campaigns.
   */
  async queue(query: SupplyQueueQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const grants = session.grants;
    const system = hasPermission(grants, 'SUPPLY_REQUEST_HANDOVER', { campaignId: null });
    const campaignIds = [...new Set(grants.flatMap((grant) => (
      grant.scope_type === 'CAMPAIGN' && grant.campaign_id && hasPermission(grants, 'SUPPLY_REQUEST_HANDOVER', { campaignId: grant.campaign_id })
        ? [grant.campaign_id]
        : []
    )))];
    const local = session.grants.find(g => g.role_code === 'WAREHOUSE_STAFF' && g.scope_type === 'WAREHOUSE')?.warehouse_id;
    if (!system && !local && campaignIds.length === 0) throw new AppError('FORBIDDEN', { status: 403 });

    const status = query.status ?? 'READY';
    const filters = { status, warehouse_id: query.warehouse_id ?? null, ...(query.q ? { q: query.q } : {}) };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const limit = query.limit ?? 20;
    const values: unknown[] = [status];
    const where = ['s.status=$1'];
    if (!system && local) where.push('s.warehouse_id=$' + values.push(local));
    else if (!system) {
      values.push(campaignIds);
      where.push(`s.campaign_id=ANY($${values.length}::uuid[])`);
    }
    if (query.warehouse_id) {
      values.push(query.warehouse_id);
      where.push(`s.warehouse_id=$${values.length}`);
    }
    const pattern = searchPattern(query.q);
    if (pattern) {
      const parameter = `$${values.push(pattern)}`;
      // Never search the pickup code: the queue must not reveal or confirm it (the team leader reads it at handover).
      where.push(`(s.team_name ILIKE ${parameter} ESCAPE '!' OR w.name ILIKE ${parameter} ESCAPE '!')`);
    }
    // Open requests are served oldest first (closest to expiry); history is newest first.
    const ascending = status === 'READY';
    if (cursor) {
      values.push(cursor.sort[0], cursor.id);
      where.push(`(s.created_at,s.id) ${ascending ? '>' : '<'} ($${values.length - 1}::timestamptz,$${values.length}::uuid)`);
    }
    values.push(limit + 1);
    const order = ascending ? 'ASC' : 'DESC';
    const select = supplyRequestSelect.replace(
      'SELECT ',
      `SELECT to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,`,
    );
    const rows = await this.dataSource.query(
      `${select} WHERE ${where.join(' AND ')} ORDER BY s.created_at ${order},s.id ${order} LIMIT $${values.length}`,
      values,
    ) as Array<SupplyRequestRow & { cursor_created_at: string }>;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const lines = await loadSupplyLines(this.dataSource, page.map((row) => row.id));
    const next = more ? page.at(-1) : undefined;
    return {
      items: page.map((row) => warehouseQueueView(row, lines.filter((line) => line.supply_request_id === row.id))),
      more,
      ...(next ? { cursor: encodeKeysetCursor([next.cursor_created_at], next.id, filters) } : {}),
    };
  }

  private canRequest(grants: Parameters<typeof supplyActor>[0], userId: string, mission: ResponseMission): boolean {
    try {
      supplyActor(grants, userId, mission);
      return ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status);
    } catch {
      return false;
    }
  }

  private canSettle(grants: Parameters<typeof supplyActor>[0], userId: string, mission: ResponseMission): boolean {
    try { supplyActor(grants, userId, mission); return true; } catch { return false; }
  }

  private requireMissionReader(grants: Parameters<typeof supplyActor>[0], userId: string, mission: ResponseMission): void {
    if (mission.member_user_ids.includes(userId)) return;
    supplyActor(grants, userId, mission);
  }
}
