import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { postgresOptions } from '@c48/technical/persistence/postgres-options';
import { IDENTITY_SERVICE_TOKEN_CONFIG, issueServiceToken, ServiceName, ServiceTokenConfig } from '../auth/service-tokens';

interface IntrospectionRow {
  user_id: string;
  display_name: string;
  status: 'ACTIVE' | 'DISABLED';
  must_change_password: boolean;
  user_authz_version: number;
  family_authz_version: number;
  revoked_at: Date | null;
  absolute_expires_at: Date;
  grant_id: string | null;
  role_code: string | null;
  scope_type: string | null;
  warehouse_id: string | null;
  campaign_id: string | null;
}
type ActiveUserCheck = { active: true } | { active: false; reason: 'USER_NOT_FOUND' | 'USER_INACTIVE' };
type TeamLeaderEligibilityReason = 'USER_NOT_FOUND' | 'USER_INACTIVE' | 'VOLUNTEER_GRANT_REQUIRED';
type TeamLeaderEligibility = { eligible: true } | { eligible: false; reason: TeamLeaderEligibilityReason };
type ActiveUserSearchRow = {
  id: string;
  username: string;
  display_name: string;
  created_at: Date | string;
  is_volunteer?: boolean;
};

const userIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

@Injectable()
export class InternalService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InternalService.name);
  private readonly introspectionDataSource: DataSource;

  constructor(
    @Inject(IDENTITY_SERVICE_TOKEN_CONFIG) private readonly config: ServiceTokenConfig,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    const options = postgresOptions([], 'identity');
    this.introspectionDataSource = new DataSource({
      ...options,
      extra: { ...options.extra, max: 4, statement_timeout: 500, application_name: 'c48_identity_introspect' },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.introspectionDataSource.initialize();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.introspectionDataSource.isInitialized) await this.introspectionDataSource.destroy();
  }

  issueToken(input: { client_id: string; client_secret: string; audience: ServiceName }): { access_token: string; expires_in: 300 } {
    const caller = (Object.keys(this.config.clients) as ServiceName[])
      .find((service) => this.config.clients[service]?.id === input.client_id);
    if (!caller) throw new AppError('UNAUTHENTICATED', { status: 401 });
    return {
      access_token: issueServiceToken(this.config, caller, input.client_secret, input.audience),
      expires_in: 300,
    };
  }

  async introspect(input: { sid: string; sub: string }): Promise<Record<string, unknown>> {
    const rows = await this.introspectionDataSource.query(
      `SELECT sf.user_id, u.display_name, u.status, u.must_change_password, u.authz_version AS user_authz_version,
              sf.authz_version AS family_authz_version, sf.revoked_at, sf.absolute_expires_at,
              g.id AS grant_id, g.role_code, g.scope_type, g.campaign_id, g.warehouse_id
         FROM session_family sf JOIN app_user u ON u.id = sf.user_id
         LEFT JOIN role_grant g ON g.user_id = u.id AND g.revoked_at IS NULL
        WHERE sf.id = $1 AND sf.user_id = $2
        ORDER BY g.created_at, g.id`,
      [input.sid, input.sub],
    ) as IntrospectionRow[];
    const first = rows[0];
    if (!first) return { active: false, user_id: input.sub, display_name: null, status: null, authz_version: null, grants: [] };
    const grants = rows.flatMap((row) => row.grant_id ? [{
      role_code: row.role_code,
      scope_type: row.scope_type,
      campaign_id: row.campaign_id,
      ...(row.warehouse_id ? { warehouse_id: row.warehouse_id } : {}),
    }] : []);
    const currentSession = !first.revoked_at && Number(first.user_authz_version) === Number(first.family_authz_version) &&
      new Date(first.absolute_expires_at).getTime() > Date.now();
    const active = first.status === 'ACTIVE' && !first.must_change_password && currentSession;
    return {
      active,
      password_change_required: first.status === 'ACTIVE' && first.must_change_password && currentSession,
      user_id: first.user_id,
      display_name: first.display_name,
      status: first.status,
      authz_version: Number(first.user_authz_version),
      grants,
    };
  }

  async lookupUsers(ids: string[]): Promise<{ items: Array<{ id: string; display_name: string }> }> {
    this.logger.log(`IDENTITY_USERS_LOOKUP count=${ids.length}`);
    const items = await this.introspectionDataSource.query(
      'SELECT id, display_name FROM app_user WHERE id = ANY($1::uuid[]) ORDER BY id',
      [ids],
    ) as Array<{ id: string; display_name: string }>;
    return { items };
  }

  async searchActiveUsers(
    query: string,
    pageCursor?: string,
    requestedLimit = 50,
    roleCode?: 'VOLUNTEER',
    roleCodes?: Array<'VOLUNTEER' | 'CITIZEN'>,
  ): Promise<{
    items: Array<{ id: string; username: string; display_name: string; is_volunteer?: boolean }>;
    more: boolean;
    cursor?: string;
  }> {
    const normalizedQuery = query.trim().toLowerCase();
    const normalizedRoles = roleCodes?.length ? [...new Set(roleCodes)].sort() : null;
    const filters = {
      query: normalizedQuery,
      status: 'ACTIVE',
      role_code: normalizedRoles ? null : (roleCode ?? null),
      ...(normalizedRoles ? { role_codes: normalizedRoles } : {}),
    };
    const cursor = pageCursor ? decodeKeysetCursor(pageCursor, filters) : undefined;
    if (cursor && (cursor.sort.length !== 1 || typeof cursor.sort[0] !== 'string' ||
        !Number.isFinite(new Date(cursor.sort[0]).getTime()) || !userIdPattern.test(cursor.id))) {
      throw new AppError('CURSOR_INVALID', { status: 400 });
    }

    const values: unknown[] = [];
    const where = ["status = 'ACTIVE'", 'must_change_password = false'];
    if (normalizedRoles) {
      values.push(normalizedRoles);
      where.push(`EXISTS (
        SELECT 1 FROM role_grant g WHERE g.user_id = app_user.id AND g.role_code = ANY($${values.length}::text[])
          AND g.scope_type = 'SYSTEM' AND g.revoked_at IS NULL
      )`);
    } else if (roleCode === 'VOLUNTEER') {
      where.push(`EXISTS (
        SELECT 1 FROM role_grant g WHERE g.user_id = app_user.id AND g.role_code = 'VOLUNTEER'
          AND g.scope_type = 'SYSTEM' AND g.revoked_at IS NULL
      )`);
    }
    if (normalizedQuery) {
      const escaped = normalizedQuery.replace(/[\\%_]/g, '\\$&') + '%';
      values.push(escaped);
      where.push(`(lower(username::text) LIKE $${values.length} ESCAPE E'\\\\' OR lower(display_name) LIKE $${values.length} ESCAPE E'\\\\')`);
    }
    if (cursor) {
      values.push(cursor.sort[0], cursor.id);
      where.push(`(created_at,id)<($${values.length - 1}::timestamptz,$${values.length}::uuid)`);
    }
    const limit = Math.min(requestedLimit, 100);
    values.push(limit + 1);
    const selectVolunteerFlag = normalizedRoles
      ? `, EXISTS (
            SELECT 1 FROM role_grant vg
             WHERE vg.user_id = app_user.id AND vg.role_code = 'VOLUNTEER'
               AND vg.scope_type = 'SYSTEM' AND vg.revoked_at IS NULL
          ) AS is_volunteer`
      : '';
    const rows = await this.introspectionDataSource.query(
      `SELECT id,username::text AS username,display_name,created_at${selectVolunteerFlag}
         FROM app_user WHERE ${where.join(' AND ')}
        ORDER BY created_at DESC,id DESC LIMIT $${values.length}`,
      values,
    ) as ActiveUserSearchRow[];
    const more = rows.length > limit;
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items: items.map(({ id, username, display_name, is_volunteer }) => ({
        id,
        username,
        display_name,
        ...(normalizedRoles ? { is_volunteer: Boolean(is_volunteer) } : {}),
      })),
      more,
      ...(more && last ? { cursor: encodeKeysetCursor([new Date(last.created_at).toISOString()], last.id, filters) } : {}),
    };
  }

  async grantVolunteerRole(
    userId: string,
    actorUserId: string,
    reason: string,
  ): Promise<{ granted: boolean; already_had: boolean }> {
    return this.dataSource.transaction(async (manager) => {
      const users = await manager.query(
        'SELECT id, status, must_change_password, authz_version FROM app_user WHERE id = $1 FOR UPDATE',
        [userId],
      ) as Array<{ id: string; status: string; must_change_password: boolean; authz_version: number }>;
      const user = users[0];
      if (!user || user.status !== 'ACTIVE' || user.must_change_password) {
        throw new AppError('STATE_TRANSITION_INVALID', {
          status: 409,
          userMessage: 'Tài khoản không ở trạng thái hoạt động để nhận quyền Tình nguyện viên.',
        });
      }
      const existing = await manager.query(
        `SELECT id FROM role_grant
          WHERE user_id = $1 AND role_code = 'VOLUNTEER' AND scope_type = 'SYSTEM' AND revoked_at IS NULL
          LIMIT 1`,
        [userId],
      ) as Array<{ id: string }>;
      if (existing[0]) {
        return { granted: false, already_had: true };
      }
      const inserted = await manager.query(
        `INSERT INTO role_grant (user_id, role_code, scope_type, campaign_id)
         VALUES ($1, 'VOLUNTEER', 'SYSTEM', NULL)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [userId],
      ) as Array<{ id: string }>;
      const grantId = inserted[0]?.id;
      if (!grantId) {
        return { granted: false, already_had: true };
      }
      const nextAuthzVersion = Number(user.authz_version) + 1;
      await manager.query(
        'UPDATE app_user SET authz_version = $2, version = version + 1 WHERE id = $1',
        [userId, nextAuthzVersion],
      );
      await manager.query(
        'UPDATE session_family SET authz_version = $2 WHERE user_id = $1 AND revoked_at IS NULL',
        [userId, nextAuthzVersion],
      );
      await manager.query(
        `INSERT INTO audit_log (actor_user_id, action, entity_type, entity_id, before_state, after_state, reason)
         VALUES ($1, 'GRANT_CREATED', 'role_grant', $2, NULL, $3::jsonb, $4)`,
        [
          actorUserId,
          grantId,
          JSON.stringify({ user_id: userId, role_code: 'VOLUNTEER', scope_type: 'SYSTEM', reason }),
          reason,
        ],
      );
      return { granted: true, already_had: false };
    });
  }

  async activeUserCheck(userId: string): Promise<ActiveUserCheck> {
    const rows = await this.introspectionDataSource.query(
      'SELECT status FROM app_user WHERE id = $1',
      [userId],
    ) as Array<{ status: string }>;
    if (!rows[0]) return { active: false, reason: 'USER_NOT_FOUND' };
    return rows[0].status === 'ACTIVE' ? { active: true } : { active: false, reason: 'USER_INACTIVE' };
  }

  async teamLeaderEligibility(userId: string): Promise<TeamLeaderEligibility> {
    const rows = await this.introspectionDataSource.query(
      `SELECT CASE
                WHEN u.id IS NULL THEN 'USER_NOT_FOUND'
                WHEN u.status <> 'ACTIVE' OR u.must_change_password THEN 'USER_INACTIVE'
                WHEN NOT EXISTS (
                  SELECT 1 FROM role_grant g
                   WHERE g.user_id = u.id AND g.role_code = 'VOLUNTEER' AND g.scope_type = 'SYSTEM' AND g.revoked_at IS NULL
                ) THEN 'VOLUNTEER_GRANT_REQUIRED'
                ELSE NULL
              END AS reason
         FROM (SELECT $1::uuid AS user_id) requested
         LEFT JOIN app_user u ON u.id = requested.user_id`,
      [userId],
    ) as Array<{ reason: TeamLeaderEligibilityReason | null }>;
    const reason = rows[0]?.reason;
    return reason ? { eligible: false, reason } : { eligible: true };
  }

  async requestCoordinators(campaignId: string | null): Promise<{ items: Array<Record<string, unknown>> }> {
    const items = await this.introspectionDataSource.query(
      `SELECT g.user_id,g.role_code,g.scope_type,g.campaign_id
         FROM role_grant g JOIN app_user u ON u.id=g.user_id
        WHERE g.revoked_at IS NULL AND u.status='ACTIVE'
          AND g.role_code='COORDINATOR' AND
              (g.scope_type='SYSTEM' OR ($1::uuid IS NOT NULL AND g.scope_type='CAMPAIGN' AND (g.campaign_id=$1 OR g.campaign_id IS NULL)))
        ORDER BY g.user_id,g.role_code,g.scope_type,g.campaign_id`,
      [campaignId],
    ) as Array<Record<string, unknown>>;
    return { items };
  }
}
