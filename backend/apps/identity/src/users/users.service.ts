import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, ResourceRef } from '@c48/technical/idempotency/idempotency';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { AuthService } from '../auth/auth.service';
import { AdminRequest, IdentityAdminSupport } from '../admin/admin-security';
import { CreateUserDto, ResetPasswordDto, UserListQueryDto, UserVersionActionDto } from './users.dto';

const vietnameseAccents = 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ';
function foldVietnamese(value: string): string {
  return value.toLocaleLowerCase('vi-VN').normalize('NFD').replace(/[\u0300-\u036f]/gu, '').replaceAll('đ', 'd');
}
const plainVietnamese = foldVietnamese(vietnameseAccents);

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  status: 'ACTIVE' | 'DISABLED';
  must_change_password: boolean;
  version: number;
  created_at: Date;
  cursor_created_at?: string;
  role_codes?: string[];
}

function publicUser(row: UserRow): Record<string, unknown> {
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    status: row.status,
    must_change_password: row.must_change_password,
    version: Number(row.version),
    created_at: new Date(row.created_at).toISOString(),
    ...(Array.isArray(row.role_codes) ? { role_codes: row.role_codes } : {}),
  };
}

async function readUser(manager: Pick<EntityManager, 'query'>, id: string): Promise<Record<string, unknown>> {
  const rows = await manager.query(
    `SELECT id, username, display_name, status, must_change_password, version, created_at
       FROM app_user WHERE id = $1`, [id],
  ) as UserRow[];
  if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
  return publicUser(rows[0]);
}

@Injectable()
export class UsersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: IdempotencyService,
    private readonly support: IdentityAdminSupport,
    private readonly authService: AuthService,
  ) {}

  async list(dto: UserListQueryDto): Promise<Record<string, unknown>> {
    const query = dto.query?.trim() || null;
    const filters = { query: query ? foldVietnamese(query) : null, status: dto.status ?? null, from: dto.from ?? null, to: dto.to ?? null };
    const cursor = dto.cursor ? decodeKeysetCursor(dto.cursor, filters) : null;
    if (cursor && cursor.sort.length !== 1) throw new AppError('CURSOR_INVALID', { status: 400 });
    const values: unknown[] = [];
    const where: string[] = [];
    if (dto.status) {
      values.push(dto.status);
      where.push(`status = $${values.length}`);
    }
    if (dto.from) {
      values.push(dto.from);
      where.push(`created_at >= $${values.length}::timestamptz`);
    }
    if (dto.to) {
      values.push(dto.to);
      where.push(`created_at < $${values.length}::timestamptz`);
    }
    if (query) {
      const escaped = '%' + foldVietnamese(query).replace(/[\\%_]/g, '\\$&') + '%';
      values.push(escaped, vietnameseAccents, plainVietnamese);
      const index = values.length;
      where.push(`(lower(username::text) LIKE $${index - 2} ESCAPE E'\\\\' OR translate(lower(display_name), $${index - 1}, $${index}) LIKE $${index - 2} ESCAPE E'\\\\')`);
    }
    if (cursor) {
      if (typeof cursor.sort[0] !== 'string') throw new AppError('CURSOR_INVALID', { status: 400 });
      values.push(cursor.sort[0], cursor.id);
      where.push(`(created_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`);
    }
    values.push(Math.min(dto.limit ?? 50, 100) + 1);
    const rows = await this.dataSource.query(
      `SELECT id, username, display_name, status, must_change_password, version, created_at,
              created_at::text AS cursor_created_at,
              COALESCE(ARRAY(
                SELECT DISTINCT CASE WHEN g.role_code = 'COORDINATOR' AND g.scope_type = 'CAMPAIGN' THEN 'SUB_COORDINATOR' ELSE g.role_code END
                  FROM role_grant g
                 WHERE g.user_id = app_user.id AND g.revoked_at IS NULL
                 ORDER BY 1
              ), ARRAY[]::text[]) AS role_codes
         FROM app_user${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
        ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
      values,
    ) as UserRow[];
    const more = rows.length > (dto.limit ?? 50);
    const items = rows.slice(0, dto.limit ?? 50);
    const last = items.at(-1);
    return {
      items: items.map(publicUser),
      next_cursor: more && last ? encodeKeysetCursor([last.cursor_created_at!], last.id, filters) : null,
    };
  }

  async get(id: string): Promise<Record<string, unknown>> {
    const user = await readUser(this.dataSource, id);
    const grants = await this.dataSource.query(
      `SELECT id, role_code, scope_type, campaign_id, warehouse_id, created_at, revoked_at
         FROM role_grant WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC, id DESC`, [id],
    ) as Array<Record<string, unknown>>;
    return { ...user, grants };
  }

  async create(dto: CreateUserDto, actor: AdminRequest): Promise<{ status: number; value: Record<string, unknown>; replay: boolean }> {
    const actorId = actor.auth!.userId;
    const passwordHash = await this.authService.hashTemporaryPassword(dto.temporary_password, dto.username);
    const { temporary_password: _temporaryPassword, ...requestPayload } = dto;
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${actorId}`,
      command: 'identity.users.create',
      key: actor.idempotencyKey!,
      requestHash: canonicalRequestHash({ ...requestPayload, temporary_password_binding: this.authService.hashTemporaryPasswordBinding(dto.temporary_password) }),
      databaseErrorMappings: { unique: { app_user_username_key: 'USERNAME_TAKEN' } },
      execute: async (manager) => {
        const inserted = await manager.query(
          `INSERT INTO app_user (username, display_name, password_hash, must_change_password)
           VALUES ($1, $2, $3, true) RETURNING id`,
          [dto.username, dto.display_name.trim(), passwordHash],
        ) as Array<{ id: string }>;
        const id = inserted[0]!.id;
        await this.support.audit(manager, actorId, 'USER_CREATED', 'app_user', id, null, {
          id, username: dto.username, display_name: dto.display_name.trim(), status: 'ACTIVE', must_change_password: true,
        }, null);
        return { status: 201, value: await readUser(manager, id), resource: { type: 'app_user', id } };
      },
      replay: async (manager, resource) => readUser(manager, this.resourceId(resource)),
    });
  }

  async setStatus(id: string, action: 'disable' | 'enable', dto: UserVersionActionDto, actor: AdminRequest) {
    const actorId = actor.auth!.userId;
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${actorId}`, command: `identity.users.${action}`, key: actor.idempotencyKey!,
      requestHash: canonicalRequestHash({ id, ...dto }),
      execute: async (manager) => {
        if (action === 'disable') await this.support.lockAdminChanges(manager);
        const before = await this.support.getUser(manager, id, true);
        if (Number(before.version) !== dto.expected_version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        if (before.status !== (action === 'disable' ? 'ACTIVE' : 'DISABLED')) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        if (action === 'disable') {
          const admins = await manager.query(
            `SELECT EXISTS (SELECT 1 FROM role_grant WHERE user_id = $1 AND role_code = 'ADMIN' AND revoked_at IS NULL) AS is_admin`, [id],
          ) as Array<{ is_admin: boolean }>;
          if (admins[0]?.is_admin) {
            await this.support.assertAnotherActiveAdmin(manager, id);
          }
        }
        const nextStatus = action === 'disable' ? 'DISABLED' : 'ACTIVE';
        const authzChange = action === 'disable' ? ', authz_version = authz_version + 1' : '';
        const [rows] = await manager.query(
          `UPDATE app_user SET status = $1, version = version + 1${authzChange}
            WHERE id = $2 AND version = $3 RETURNING id, username, display_name, status, must_change_password, version, created_at`,
          [nextStatus, id, dto.expected_version],
        ) as [UserRow[], number];
        if (!rows[0]) throw new AppError('VERSION_CONFLICT', { status: 409 });
        const after = publicUser(rows[0]);
        if (action === 'disable') await this.support.revokeSessions(manager, id, 'DISABLED');
        await this.support.audit(manager, actorId, action === 'disable' ? 'USER_DISABLED' : 'USER_ENABLED', 'app_user', id,
          { status: before.status, must_change_password: before.must_change_password, version: before.version },
          { status: after.status, must_change_password: after.must_change_password, version: after.version }, dto.reason);
        return { status: 200, value: after, resource: { type: 'app_user', id } };
      },
      replay: async (manager, resource) => readUser(manager, this.resourceId(resource)),
    });
  }

  async resetPassword(id: string, dto: ResetPasswordDto, actor: AdminRequest) {
    const actorId = actor.auth!.userId;
    const current = await this.dataSource.query('SELECT username FROM app_user WHERE id = $1', [id]) as Array<{ username: string }>;
    if (!current[0]) throw new AppError('NOT_FOUND', { status: 404 });
    const passwordHash = await this.authService.hashTemporaryPassword(dto.temporary_password, current[0].username);
    const { temporary_password: _temporaryPassword, ...requestPayload } = dto;
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${actorId}`, command: 'identity.users.reset-password', key: actor.idempotencyKey!,
      requestHash: canonicalRequestHash({ id: id.toLowerCase(), ...requestPayload, temporary_password_binding: this.authService.hashTemporaryPasswordBinding(dto.temporary_password) }),
      execute: async (manager) => {
        const before = await this.support.getUser(manager, id, true);
        if (Number(before.version) !== dto.expected_version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        const [rows] = await manager.query(
          `UPDATE app_user SET password_hash = $1, must_change_password = true,
                  authz_version = authz_version + 1, version = version + 1
            WHERE id = $2 AND version = $3
            RETURNING id, username, display_name, status, must_change_password, version, created_at`,
          [passwordHash, id, dto.expected_version],
        ) as [UserRow[], number];
        if (!rows[0]) throw new AppError('VERSION_CONFLICT', { status: 409 });
        await this.support.revokeSessions(manager, id, 'PASSWORD_RESET');
        const after = publicUser(rows[0]);
        await this.support.audit(manager, actorId, 'USER_PASSWORD_RESET', 'app_user', id,
          { status: before.status, must_change_password: before.must_change_password, version: before.version },
          { status: after.status, must_change_password: true, version: after.version }, dto.reason);
        return { status: 204, value: after, resource: { type: 'app_user', id } };
      },
      replay: async (manager, resource) => readUser(manager, this.resourceId(resource)),
    });
  }

  private resourceId(resource: ResourceRef | null): string {
    if (!resource || resource.type !== 'app_user') throw new AppError('INTERNAL_ERROR', { status: 500 });
    return resource.id;
  }
}
