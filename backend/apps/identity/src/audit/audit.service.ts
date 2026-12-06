import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { AuditListQueryDto } from './audit.dto';

interface AuditRow {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  reason: string | null;
  correlation_id: string | null;
  created_at: Date;
}

@Injectable()
export class AuditService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(dto: AuditListQueryDto): Promise<Record<string, unknown>> {
    if (!['app_user', 'role_grant'].includes(dto.entity_type)) throw new AppError('VALIDATION_FAILED', { status: 400,
      fieldErrors: { entity_type: ['Loại bản ghi hợp lệ: app_user, role_grant.'] }, details: { allowed: ['app_user', 'role_grant'] } });
    if (dto.from && dto.to && Date.parse(dto.from) >= Date.parse(dto.to)) {
      throw new AppError('VALIDATION_FAILED', {
        status: 400,
        userMessage: 'Ngày bắt đầu phải trước ngày kết thúc.',
        fieldErrors: {
          from: ['Ngày bắt đầu phải trước ngày kết thúc.'],
          to: ['Ngày bắt đầu phải trước ngày kết thúc.'],
        },
      });
    }
    const filters = {
      entity_type: dto.entity_type,
      entity_id: dto.entity_id ?? null,
      from: dto.from ?? null,
      to: dto.to ?? null,
    };
    const cursor = dto.cursor ? decodeKeysetCursor(dto.cursor, filters) : null;
    if (cursor && (cursor.sort.length !== 1 || typeof cursor.sort[0] !== 'string')) throw new AppError('CURSOR_INVALID', { status: 400 });
    const values: unknown[] = [dto.entity_type];
    let where = 'entity_type = $1';
    if (dto.entity_id !== undefined) {
      values.push(dto.entity_id);
      where += ` AND entity_id = $${values.length}`;
    }
    if (dto.from) {
      values.push(dto.from);
      where += ` AND created_at >= $${values.length}::timestamptz`;
    }
    if (dto.to) {
      values.push(dto.to);
      where += ` AND created_at < $${values.length}::timestamptz`;
    }
    if (cursor) {
      values.push(cursor.sort[0], cursor.id);
      where += ` AND (created_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::bigint)`;
    }
    values.push(Math.min(dto.limit ?? 50, 100) + 1);
    const rows = await this.dataSource.query(
      `SELECT id, actor_user_id, action, entity_type, entity_id, before_state, after_state, reason, correlation_id, created_at
         FROM audit_log WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
      values,
    ) as AuditRow[];
    const more = rows.length > (dto.limit ?? 50);
    const page = rows.slice(0, dto.limit ?? 50);
    const ids = page.filter((row) => ['app_user', 'role_grant'].includes(row.entity_type) &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(row.entity_id)).map((row) => row.entity_id);
    ids.push(...page.map(row => row.actor_user_id).filter((id): id is string => typeof id === 'string'));
    const subjects = ids.length ? await this.dataSource.query(
      `SELECT id::text,display_name FROM app_user WHERE id=ANY($1::uuid[])
       UNION ALL SELECT g.id::text,u.display_name FROM role_grant g JOIN app_user u ON u.id=g.user_id WHERE g.id=ANY($1::uuid[])`,
      [ids],
    ) as Array<{ id: string; display_name: string }> : [];
    const subjectNames = new Map(subjects.map((subject) => [subject.id, subject.display_name]));
    const items = page.map((row) => ({ ...row, subject_display_name: subjectNames.get(row.entity_id) ?? null,
      actor_display_name: row.actor_user_id ? subjectNames.get(row.actor_user_id) ?? null : null,
      created_at: new Date(row.created_at).toISOString() }));
    const last = rows[Math.min(rows.length, dto.limit ?? 50) - 1];
    return {
      items,
      next_cursor: more && last ? encodeKeysetCursor([new Date(last.created_at).toISOString()], last.id, filters) : null,
    };
  }
}
