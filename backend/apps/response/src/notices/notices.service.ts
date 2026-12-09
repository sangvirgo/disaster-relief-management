import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { ReporterSessionService } from '../requests/reporter-session';
import { NoticePageQueryDto } from './notices.dto';
import { searchPattern } from '@c48/technical/pagination/search';

interface NoticeRow {
  id: string;
  notice_type: string;
  payload: Record<string, unknown>;
  created_at: Date | string;
  read_at: Date | string | null;
  cursor_created_at: string;
  resolved_tracking_code: string | null;
  resolved_category_code: string | null;
}

const cursorTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;
const cursorIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function validCursor(cursor: ReturnType<typeof decodeKeysetCursor>): boolean {
  const timestamp = cursor.sort[0];
  return cursor.sort.length === 1 && typeof timestamp === 'string' &&
    cursorTimestampPattern.test(timestamp) && Number.isFinite(Date.parse(timestamp)) &&
    new Date(timestamp).toISOString().slice(0, 19) === timestamp.slice(0, 19) && cursorIdPattern.test(cursor.id);
}

@Injectable()
export class NoticesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: ReporterSessionService,
  ) {}

  async list(query: NoticePageQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const filters = {
      recipient_user_id: session.userId,
      ...(query.unread === undefined ? {} : { unread: query.unread }),
      ...(query.q ? { q: query.q } : {}),
    };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    if (cursor && !validCursor(cursor)) throw new AppError('CURSOR_INVALID', { status: 400 });
    const limit = query.limit ?? 50;
    const unreadClause = query.unread === 'true' ? ' AND read_at IS NULL' : query.unread === 'false' ? ' AND read_at IS NOT NULL' : '';
    const rows = await this.dataSource.query(
      `SELECT notice.id,notice.notice_type,notice.payload,notice.created_at,notice.read_at,
              to_char(notice.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
              COALESCE(req.tracking_code, mreq.tracking_code) AS resolved_tracking_code,
              COALESCE(req.incident_category_code, mreq.incident_category_code) AS resolved_category_code
         FROM notice
         LEFT JOIN assistance_request req ON req.id::text = notice.payload->>'request_id'
         LEFT JOIN mission mis ON mis.id::text = notice.payload->>'mission_id'
         LEFT JOIN assistance_request mreq ON mreq.id = mis.request_id
        WHERE notice.recipient_user_id=$1${unreadClause.replace(/\bread_at\b/g, 'notice.read_at')}
          AND ($2::timestamptz IS NULL OR (notice.created_at,notice.id)<($2::timestamptz,$3::uuid))
          AND ($5::text IS NULL OR COALESCE(req.tracking_code, mreq.tracking_code) ILIKE $5 ESCAPE '!')
        ORDER BY notice.created_at DESC,notice.id DESC LIMIT $4`,
      [session.userId, cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1, searchPattern(query.q)],
    ) as NoticeRow[];
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    const [unread] = await this.dataSource.query('SELECT count(*)::int AS count FROM notice WHERE recipient_user_id=$1 AND read_at IS NULL', [session.userId]) as Array<{ count: number }>;

    return {
      items: page.map((row) => {
        const enrichedPayload: Record<string, unknown> = {
          ...row.payload,
          ...(row.resolved_tracking_code && !row.payload.tracking_code ? { tracking_code: row.resolved_tracking_code } : {}),
          ...(row.resolved_category_code && !row.payload.incident_category_code ? { incident_category_code: row.resolved_category_code } : {}),
        };
        return {
          id: row.id,
          notice_type: row.notice_type,
          payload: enrichedPayload,
          created_at: toIso(row.created_at),
          read_at: row.read_at === null ? null : toIso(row.read_at),
        };
      }),
      more,
      unread_count: Number(unread?.count ?? 0),
      ...(next ? { cursor: encodeKeysetCursor([next.cursor_created_at], next.id, filters) } : {}),
    };
  }

  async markRead(noticeId: string, request: Request): Promise<{ id: string; read_at: string }> {
    const session = await this.sessions.require(request);
    const [rows] = await this.dataSource.query(
      `UPDATE notice SET read_at=COALESCE(read_at,clock_timestamp())
        WHERE id=$1 AND recipient_user_id=$2 RETURNING id,read_at`,
      [noticeId, session.userId],
    ) as [Array<{ id: string; read_at: Date | string }>, number];
    const row = rows[0];
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    return { id: row.id, read_at: toIso(row.read_at) };
  }
}
