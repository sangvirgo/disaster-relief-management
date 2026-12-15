import { hasPendingRelease, readRecount, recountAdjustmentIds } from './receipt-settlement';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { Grant, hasPermission, Permission } from '@c48/identity-contracts/permissions';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { hasWarehouseScope } from '../stock/stock.scope';
import { driveScopeSql } from '../drives/drives.helpers';
import { DonationPageQueryDto } from '../drives/donations.dto';
import { DonationDisputePageQueryDto } from './donation-receipts.dto';
import { readReceiptView } from './donation-receipts.read';
import { involvedInDeliverySql } from './donation-receipts.helpers';
import { searchPattern } from '@c48/technical/pagination/search';

interface TimeRow {
  id: string;
  cursor_at: string;
}

@Injectable()
export class DonationReceiptsQueriesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: LogisticsSessionService,
  ) {}

  async deliveries(query: DonationPageQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const permissions: Permission[] = ['DONATION_INTAKE', 'DONATION_REVIEW'];
    const filters = { route: 'logistics.donation-deliveries', user_id: session.userId, grants: session.grants,
      drive_id: query.drive_id ?? null, campaign_id: query.campaign_id ?? null,
      warehouse_id: query.warehouse_id ?? null, status: query.status ?? null, ...(query.q ? { q: query.q } : {}),
      from: query.from ?? null, to: query.to ?? null };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : null;
    if (cursor && !validTimeCursor(cursor)) throw new AppError('CURSOR_INVALID', { status: 400 });

    const values: unknown[] = [];
    const conditions = [driveScopeSql(session.grants, values, permissions, 'd')];
    if (query.drive_id) conditions.push(`d.id=$${values.push(query.drive_id)}`);
    if (query.campaign_id) conditions.push(`d.campaign_id=$${values.push(query.campaign_id)}`);
    if (query.warehouse_id) conditions.push(`d.intake_warehouse_id=$${values.push(query.warehouse_id)}`);
    if (query.status) conditions.push(`dd.status=$${values.push(query.status)}`);
    if (query.from) conditions.push(`dd.created_at >= $${values.push(query.from)}::timestamptz`);
    if (query.to) conditions.push(`dd.created_at < $${values.push(query.to)}::timestamptz`);
    const deliveryPattern = searchPattern(query.q);
    if (deliveryPattern) {
      const parameter = `$${values.push(deliveryPattern)}`;
      // The list masks donor phones, so the phone is not searchable here either.
      conditions.push(`(dd.public_code ILIKE ${parameter} ESCAPE '!' OR dd.donor_name ILIKE ${parameter} ESCAPE '!' OR d.title ILIKE ${parameter} ESCAPE '!')`);
    }
    if (cursor) {
      values.push(cursor.sort[0], cursor.id);
      conditions.push(`(dd.created_at,dd.id)<($${values.length - 1}::timestamptz,$${values.length}::uuid)`);
    }
    const limit = query.limit ?? 50;
    values.push(limit + 1);
    const rows = await this.dataSource.query(
      `SELECT dd.id,dd.drive_id,d.title AS drive_title,d.campaign_id,d.intake_warehouse_id,w.name AS warehouse_name,dd.public_code,dd.donor_name,
              dd.donor_phone,dd.status,dd.version,r.id AS receipt_id,
              dd.created_at,to_char(dd.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('item_name',i.name,'unit_name',u.display_name,'quantity',dl.declared_quantity::text) ORDER BY i.name)
                          FROM donation_line dl JOIN item i ON i.id=dl.item_id JOIN unit u ON u.code=i.unit_code
                         WHERE dl.delivery_id=dd.id
                           AND dl.revision=(SELECT max(revision) FROM donation_declaration WHERE delivery_id=dd.id)),'[]'::jsonb) AS declared_items,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('item_name',t.name,'unit_name',t.unit_name,'quantity',t.quantity) ORDER BY t.name)
                          FROM (SELECT i.name,u.display_name AS unit_name,SUM(sm.delta_on_hand)::text AS quantity
                                  FROM stock_movement sm JOIN stock_balance sb ON sb.id=sm.balance_id
                                  JOIN item i ON i.id=sb.item_id JOIN unit u ON u.code=i.unit_code
                                 WHERE (sm.receipt_id=r.id AND sm.movement_type IN ('RECEIPT','RECEIPT_HELD_RELEASE'))
                                    OR sm.adjustment_id IN (${recountAdjustmentIds('r.id')})
                                 GROUP BY i.id,i.name,u.display_name) t),'[]'::jsonb) AS accepted_items
         FROM donation_delivery dd JOIN donation_drive d ON d.id=dd.drive_id
         JOIN warehouse w ON w.id=d.intake_warehouse_id LEFT JOIN donation_receipt r ON r.delivery_id=dd.id
        WHERE ${conditions.join(' AND ')} ORDER BY dd.created_at DESC,dd.id DESC LIMIT $${values.length}`,
      values,
    ) as Array<Record<string, unknown> & TimeRow>;
    return page(rows, limit, filters);
  }

  async receipt(id: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const receipt = await readReceiptView(this.dataSource, id);
    assertReceiptRead(session.grants, { campaign_id: receipt.campaign_id });
    const value = receipt.value;
    const count = value.count as { revision: number; declaration_revision: number; note: string | null; lines: Array<Record<string, unknown>> } | null;
    if (!count) return { ...value, generated_at: new Date().toISOString() };
    const owners = await this.dataSource.query(
      `SELECT counted_by_user_id,
              EXISTS(SELECT 1 FROM receipt_count WHERE receipt_id=$1 AND counted_by_user_id=$3) AS is_count_author
         FROM receipt_count WHERE receipt_id=$1 AND revision=$2`,
      [id, count.revision, session.userId],
    ) as Array<{ counted_by_user_id: string; is_count_author: boolean }>;
    const isOwnCount = owners[0]?.counted_by_user_id === session.userId;
    const isCountAuthor = Boolean(owners[0]?.is_count_author);
    const delivery = value.delivery as { status: string };
    const posted = delivery.status === 'POSTED';
    const canReleaseHeld = posted && !isCountAuthor && count.revision > 1 &&
      (value.review as { decision?: string } | null)?.decision === 'APPROVE' &&
      await hasPendingRelease(this.dataSource, id, count.revision);
    const blind = delivery.status === 'PENDING_REVIEW' && !value.review && !isOwnCount;
    return {
      ...value,
      ...(posted ? { recount: await readRecount(this.dataSource, id), can_release_held: canReleaseHeld } : {}),
      count: blind ? {
        revision: count.revision,
        declaration_revision: count.declaration_revision,
        is_own_count: false,
        is_count_author: isCountAuthor,
        lines: count.lines.filter((line) => line.has_count_line).map((line) => ({
          item_id: line.item_id,
          item_name: line.item_name,
          unit_name: line.unit_name,
          unit_scale: line.unit_scale,
          has_count_line: true,
        })),
      } : { ...count, is_own_count: isOwnCount, is_count_author: isCountAuthor },
      generated_at: new Date().toISOString(),
    };
  }

  async disputes(query: DonationDisputePageQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const permissions: Permission[] = ['DONATION_REVIEW'];
    const filters = { route: 'logistics.donation-disputes', user_id: session.userId, grants: session.grants,
      status: query.status ?? null, ...(query.q ? { q: query.q } : {}), from: query.from ?? null, to: query.to ?? null };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : null;
    if (cursor && !validTimeCursor(cursor)) throw new AppError('CURSOR_INVALID', { status: 400 });

    const values: unknown[] = [];
    const conditions = [driveScopeSql(session.grants, values, permissions, 'd')];
    // A reviewer who counted, reviewed or posted this donation (or opened/owns it) never sees its disputes.
    const viewerId = `$${values.push(session.userId)}::uuid`;
    conditions.push(`NOT ${involvedInDeliverySql('dd.id', viewerId)}`);
    if (query.status) conditions.push(`dis.status=$${values.push(query.status)}`);
    if (query.from) conditions.push(`dis.opened_at >= $${values.push(query.from)}::timestamptz`);
    if (query.to) conditions.push(`dis.opened_at < $${values.push(query.to)}::timestamptz`);
    const disputePattern = searchPattern(query.q);
    if (disputePattern) {
      const parameter = `$${values.push(disputePattern)}`;
      conditions.push(`(dd.public_code ILIKE ${parameter} ESCAPE '!' OR d.title ILIKE ${parameter} ESCAPE '!' OR dis.reason ILIKE ${parameter} ESCAPE '!')`);
    }
    if (cursor) {
      values.push(cursor.sort[0], cursor.id);
      conditions.push(`(dis.opened_at,dis.id)<($${values.length - 1}::timestamptz,$${values.length}::uuid)`);
    }
    const limit = query.limit ?? 50;
    values.push(limit + 1);
    const rows = await this.dataSource.query(
      `SELECT dis.id,dis.delivery_id,dis.status,dis.opened_by_kind,dis.reason,dis.resolution_note,
              COALESCE(dis.recount_allowed_by_user_id=${viewerId},false) AS recount_allowed_by_me,
              dis.opened_at,dis.resolved_at,dis.recount_matched,dd.public_code,dd.drive_id,d.title AS drive_title,
              dd.donor_phone,
              to_char(dis.opened_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
         FROM donation_dispute dis JOIN donation_delivery dd ON dd.id=dis.delivery_id
         JOIN donation_drive d ON d.id=dd.drive_id JOIN warehouse w ON w.id=d.intake_warehouse_id
        WHERE ${conditions.join(' AND ')} ORDER BY dis.opened_at DESC,dis.id DESC LIMIT $${values.length}`,
      values,
    ) as Array<Record<string, unknown> & TimeRow>;
    return page(rows, limit, filters);
  }

}

function assertReceiptRead(grants: readonly Grant[], scope: { campaign_id: string | null }): void {
  if (!hasWarehouseScope(grants, scope)) throw new AppError('NOT_FOUND', { status: 404 });
  if (!hasPermission(grants, 'DONATION_INTAKE', { campaignId: scope.campaign_id }) &&
      !hasPermission(grants, 'DONATION_REVIEW', { campaignId: scope.campaign_id })) {
    throw new AppError('FORBIDDEN', { status: 403 });
  }
}

function validTimeCursor(cursor: ReturnType<typeof decodeKeysetCursor>): boolean {
  const [sort] = cursor.sort;
  return cursor.sort.length === 1 && typeof sort === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(sort) && Number.isFinite(Date.parse(sort)) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(cursor.id);
}

function page(rows: Array<Record<string, unknown> & TimeRow>, limit: number, filters: unknown): Record<string, unknown> {
  const items = rows.slice(0, limit);
  const more = rows.length > limit;
  const last = items.at(-1);
  return {
    positions: items.map(item => ({ at: item.cursor_at, cursor: encodeKeysetCursor([item.cursor_at], item.id, filters) })),
    items: items.map(({ cursor_at: _cursorAt, donor_phone: phone, ...row }) => ({
      ...row,
      ...(phone === undefined ? {} : { donor_phone: maskDonorPhone(String(phone)) }),
      ...(row.created_at ? { created_at: new Date(row.created_at as Date | string).toISOString() } : {}),
      ...(row.opened_at ? { opened_at: new Date(row.opened_at as Date | string).toISOString() } : {}),
      ...(row.resolved_at !== undefined ? { resolved_at: row.resolved_at ? new Date(row.resolved_at as Date | string).toISOString() : null } : {}),
      ...(row.version === undefined ? {} : { version: Number(row.version) }),
    })),
    more,
    ...(more && last ? { cursor: encodeKeysetCursor([last.cursor_at], last.id, filters) } : {}),
  };
}

function maskDonorPhone(phone: string): string {
  const prefixLength = phone.startsWith('+') ? 3 : 2;
  return `${phone.slice(0, prefixLength)}${'*'.repeat(Math.max(0, phone.length - prefixLength - 2))}${phone.slice(-2)}`;
}
