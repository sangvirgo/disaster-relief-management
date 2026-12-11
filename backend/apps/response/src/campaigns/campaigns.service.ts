import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, IdempotentResult, ResourceRef } from '@c48/technical/idempotency/idempotency';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { Grant, hasPermission } from '@c48/identity-contracts/permissions';
import { CampaignActionDto, CampaignAreaDto, CampaignCreateDto, CampaignListQueryDto, CampaignPageQueryDto, CampaignPatchDto, CampaignReasonActionDto } from './campaigns.dto';
import { searchPattern } from '@c48/technical/pagination/search';
import { attachUnmatchedInArea } from './campaign-area';
import {
  campaignNextStatus, campaignScopePredicate, campaignView, cleanCampaignName, CampaignAction, CampaignRow,
  publicCampaignView, validCampaignCursor, validateCampaignDates, validateCampaignSpatial,
} from './campaigns.helpers';
import { ReporterSession, ReporterSessionService } from '../requests/reporter-session';

export interface CampaignCommandRequest extends Request {
  idempotencyKey?: string;
}

type CampaignPage = { items: Record<string, unknown>[]; more: boolean; cursor?: string };
type CampaignPermission = 'CAMPAIGN_READ' | 'CAMPAIGN_MANAGE' | 'CAMPAIGN_SETUP_MANAGE';

/** Activation is part of campaign setup (OPERATIONS_MANAGER only); pause, resume and close stay with coordination. */
function transitionPermission(action: CampaignAction): CampaignPermission {
  return action === 'activate' ? 'CAMPAIGN_SETUP_MANAGE' : 'CAMPAIGN_MANAGE';
}

const campaignColumns = `id,name,objective,status,starts_at,ends_at,version,created_at,
  CASE WHEN center IS NULL THEN NULL ELSE ST_Y(center::geometry) END AS center_latitude,
  CASE WHEN center IS NULL THEN NULL ELSE ST_X(center::geometry) END AS center_longitude,radius_m,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at`;

@Injectable()
export class CampaignsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: ReporterSessionService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async create(dto: CampaignCreateDto, key: string, request: Request): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    this.assertCreatePermission(session.grants);
    const name = cleanCampaignName(dto.name);
    validateCampaignDates(dto.starts_at, dto.ends_at);
    validateCampaignSpatial(dto.center ?? null, dto.radius_m ?? null);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'response.campaign.create',
      key,
      requestHash: canonicalRequestHash({ actor_user_id: session.userId, dto }),
      execute: async (manager) => {
        const rows = await manager.query(
          `INSERT INTO campaign (name,objective,starts_at,ends_at,center,radius_m,created_by_user_id)
           VALUES ($1,$2,$3,$4,CASE WHEN $5::double precision IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($6,$5),4326)::geography END,$7,$8)
           RETURNING ${campaignColumns}`,
          [name, dto.objective ?? null, dto.starts_at ?? null, dto.ends_at ?? null, dto.center?.lat ?? null,
            dto.center?.lng ?? null, dto.radius_m ?? null, session.userId],
        ) as CampaignRow[];
        const row = rows[0];
        if (!row) throw new AppError('INTERNAL_ERROR', { status: 500 });
        const value = campaignView(row);
        await this.audit(manager, session.userId, 'CAMPAIGN_CREATED', row.id, null, value, null);
        return { status: 201, value, resource: { type: 'campaign', id: row.id } };
      },
      replay: async (manager, resource) => {
        const row = await this.replayCampaign(manager, resource, session, 'CAMPAIGN_SETUP_MANAGE');
        return campaignView(row);
      },
    });
  }

  async list(query: CampaignListQueryDto, request: Request): Promise<CampaignPage> {
    const session = await this.sessions.require(request);
    const pattern = searchPattern(query.q);
    const origin = query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : null;
    const filters = { ...origin, user_id: session.userId, grants: session.grants,
      ...(query.status ? { status: query.status } : {}), ...(pattern ? { q: query.q } : {}),
      ...(query.from ? { from: query.from } : {}), ...(query.to ? { to: query.to } : {}) };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : null;
    if (cursor) {
      const valid = origin
        ? cursor.sort.length === 1 && typeof cursor.sort[0] === 'number' && Number.isFinite(cursor.sort[0]) &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cursor.id)
        : validCampaignCursor(cursor.sort, cursor.id);
      if (!valid) throw new AppError('CURSOR_INVALID', { status: 400 });
    }
    const values: unknown[] = [];
    const conditions = [campaignScopePredicate(session.grants, 'CAMPAIGN_READ', values)];
    if (query.status) conditions.push(`status=$${values.push(query.status)}`);
    if (query.from) conditions.push(`created_at >= $${values.push(query.from)}::timestamptz`);
    if (query.to) conditions.push(`created_at < $${values.push(query.to)}::timestamptz`);
    if (pattern) {
      const parameter = `$${values.push(pattern)}`;
      conditions.push(`(name ILIKE ${parameter} ESCAPE '!' OR objective ILIKE ${parameter} ESCAPE '!' OR id::text ILIKE ${parameter} ESCAPE '!')`);
    }
    if (origin) {
      const longitude = values.push(origin.lng);
      const latitude = values.push(origin.lat);
      // All terrestrial distances are below 21,000 km. Centerless campaigns sort last and remain pageable.
      const distance = `COALESCE(ST_Distance(center,ST_SetSRID(ST_MakePoint($${longitude},$${latitude}),4326)::geography,false),21000000)`;
      const after = cursor ? `WHERE (distance_m,id) > ($${values.push(cursor.sort[0])}::float8,$${values.push(cursor.id)}::uuid)` : '';
      return this.page(
        this.dataSource.query(`SELECT * FROM (SELECT ${campaignColumns},${distance} AS distance_m FROM campaign
          WHERE ${conditions.join(' AND ')}) ranked ${after} ORDER BY distance_m ASC,id ASC LIMIT $${values.length + 1}`,
          [...values, (query.limit ?? 50) + 1]) as Promise<CampaignRow[]>,
        query.limit ?? 50, filters,
      );
    }
    if (cursor) conditions.push(`(created_at,id) < ($${values.push(cursor.sort[0])}::timestamptz,$${values.push(cursor.id)}::uuid)`);
    const where = conditions.join(' AND ');
    return this.page(
      this.dataSource.query(`SELECT ${campaignColumns} FROM campaign WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT $${values.length + 1}`,
        [...values, (query.limit ?? 50) + 1]) as Promise<CampaignRow[]>,
      query.limit ?? 50,
      filters,
    );
  }

  async detail(id: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const row = await this.findCampaign(this.dataSource, id);
    this.assertCampaignPermission(session, row, 'CAMPAIGN_READ');
    return campaignView(row);
  }

  async patch(id: string, dto: CampaignPatchDto, key: string, request: Request): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const changed = ['name', 'objective', 'starts_at', 'ends_at', 'center', 'radius_m'].some((field) => Object.hasOwn(dto, field));
    if (!changed) throw new AppError('VALIDATION_FAILED', { status: 400 });
    const name = dto.name === undefined ? undefined : cleanCampaignName(dto.name);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'response.campaign.patch',
      key,
      requestHash: canonicalRequestHash({ actor_user_id: session.userId, campaign_id: id, dto }),
      execute: async (manager) => {
        const row = await this.findCampaign(manager, id, true);
        this.assertCampaignPermission(session, row, 'CAMPAIGN_MANAGE');
        if (dto.center !== undefined || dto.radius_m !== undefined) this.assertCampaignPermission(session, row, 'CAMPAIGN_SETUP_MANAGE');
        this.assertVersion(row, dto.expected_version);
        if (row.status !== 'DRAFT') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        validateCampaignDates(
          dto.starts_at === undefined ? row.starts_at : dto.starts_at,
          dto.ends_at === undefined ? row.ends_at : dto.ends_at,
        );
        validateCampaignSpatial(
          dto.center === undefined ? (row.center_latitude == null || row.center_longitude == null
            ? null : { lat: Number(row.center_latitude), lng: Number(row.center_longitude) }) : dto.center,
          dto.radius_m === undefined ? row.radius_m ?? null : dto.radius_m,
        );
        const [updated] = await manager.query(
          `UPDATE campaign SET
             name=CASE WHEN $3::boolean THEN $4::text ELSE name END,
             objective=CASE WHEN $5::boolean THEN $6::text ELSE objective END,
             starts_at=CASE WHEN $7::boolean THEN $8::timestamptz ELSE starts_at END,
             ends_at=CASE WHEN $9::boolean THEN $10::timestamptz ELSE ends_at END,
             center=CASE WHEN $11::boolean THEN CASE WHEN $12::double precision IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($13,$12),4326)::geography END ELSE center END,
             radius_m=CASE WHEN $14::boolean THEN $15::integer ELSE radius_m END,
             version=version+1 WHERE id=$1 AND version=$2 RETURNING ${campaignColumns}`,
          [id, dto.expected_version, dto.name !== undefined, name ?? null, dto.objective !== undefined, dto.objective ?? null,
            dto.starts_at !== undefined, dto.starts_at ?? null, dto.ends_at !== undefined, dto.ends_at ?? null,
            dto.center !== undefined, dto.center?.lat ?? null, dto.center?.lng ?? null, dto.radius_m !== undefined, dto.radius_m ?? null],
        ) as [CampaignRow[], number];
        const next = updated[0];
        if (!next) throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(row.version) } });
        const before = campaignView(row);
        const value = campaignView(next);
        await this.audit(manager, session.userId, 'CAMPAIGN_UPDATED', id, before, value, null);
        return { status: 200, value, resource: { type: 'campaign', id } };
      },
      replay: async (manager, resource) => campaignView(await this.replayCampaign(manager, resource, session, 'CAMPAIGN_MANAGE')),
    });
  }

  /** Changes the coordination area of a live campaign and adopts unmatched SOS that fall inside the new area. */
  async changeArea(id: string, dto: CampaignAreaDto, key: string, request: Request): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'response.campaign.area',
      key,
      requestHash: canonicalRequestHash({ actor_user_id: session.userId, campaign_id: id, dto }),
      execute: async (manager) => {
        const row = await this.findCampaign(manager, id, true);
        this.assertCampaignPermission(session, row, 'CAMPAIGN_SETUP_MANAGE');
        this.assertVersion(row, dto.expected_version);
        if (row.status === 'CLOSED') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        validateCampaignSpatial(dto.center, dto.radius_m);
        const [updated] = await manager.query(
          `UPDATE campaign SET center=ST_SetSRID(ST_MakePoint($3::double precision,$2::double precision),4326)::geography,
                  radius_m=$4::integer,version=version+1
            WHERE id=$1 AND version=$5 RETURNING ${campaignColumns}`,
          [id, dto.center.lat, dto.center.lng, dto.radius_m, dto.expected_version],
        ) as [CampaignRow[], number];
        const next = updated[0];
        if (!next) throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(row.version) } });
        const before = campaignView(row);
        const value = campaignView(next);
        await this.audit(manager, session.userId, 'CAMPAIGN_AREA_CHANGED', id, before, value, null);
        const attached = await attachUnmatchedInArea(manager, next, session.userId, 'CAMPAIGN_AREA_CHANGED');
        return { status: 200, value: { ...value, attached_request_count: attached }, resource: { type: 'campaign', id } };
      },
      replay: async (manager, resource) => campaignView(await this.replayCampaign(manager, resource, session, 'CAMPAIGN_SETUP_MANAGE')),
    });
  }

  async transition(
    id: string,
    action: CampaignAction,
    dto: CampaignActionDto | CampaignReasonActionDto,
    key: string,
    request: Request,
  ): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: `response.campaign.${action}`,
      key,
      requestHash: canonicalRequestHash({ actor_user_id: session.userId, campaign_id: id, action, dto }),
      execute: async (manager) => {
        const row = await this.findCampaign(manager, id, true);
        this.assertCampaignPermission(session, row, transitionPermission(action));
        this.assertVersion(row, dto.expected_version);
        const status = campaignNextStatus(row.status, action);
        if ((action === 'activate' || action === 'resume') && row.ends_at && new Date(row.ends_at).getTime() <= Date.now()) {
          throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Chiến dịch đã quá hạn kết thúc. Vui lòng cập nhật thời gian.' });
        }
        const reason = 'reason' in dto ? dto.reason : null;
        if ((action === 'pause' || action === 'close') && (!reason || !reason.trim())) {
          throw new AppError('VALIDATION_FAILED', { status: 400, fieldErrors: { reason: ['VALIDATION_FAILED'] } });
        }
        if (action === 'close') {
          const open = await manager.query(
            `SELECT 1 FROM assistance_request
              WHERE campaign_id=$1 AND canonical_request_id IS NULL
                AND status NOT IN ('REJECTED','DUPLICATE','RESOLVED','CLOSED','CANCELLED') LIMIT 1`,
            [id],
          ) as unknown[];
          if (open.length) throw new AppError('CAMPAIGN_HAS_OPEN_REQUESTS', { status: 409 });
        }
        const [updated] = await manager.query(
          `UPDATE campaign SET status=$3,version=version+1
            WHERE id=$1 AND version=$2 RETURNING ${campaignColumns}`,
          [id, dto.expected_version, status],
        ) as [CampaignRow[], number];
        const next = updated[0];
        if (!next) throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(row.version) } });
        const before = campaignView(row);
        const value = campaignView(next);
        if (action === 'pause' || action === 'close') {
          await manager.query(
            `UPDATE campaign_engagement SET ended_at=now(),ended_reason='CAMPAIGN_CLOSED'
              WHERE campaign_id=$1 AND ended_at IS NULL`,
            [id],
          );
        }
        await this.audit(manager, session.userId, `CAMPAIGN_${action.toUpperCase()}`, id, before, value, reason);
        // Activation adopts unmatched SOS already inside the campaign's area.
        if (action === 'activate' || action === 'resume') await attachUnmatchedInArea(manager, next, session.userId, action === 'resume' ? 'CAMPAIGN_RESUMED' : 'CAMPAIGN_ACTIVATED');
        return { status: 200, value, resource: { type: 'campaign', id } };
      },
      replay: async (manager, resource) => campaignView(await this.replayCampaign(manager, resource, session, transitionPermission(action))),
    });
  }

  async publicList(query: CampaignPageQueryDto): Promise<CampaignPage> {
    const filters = { status: ['ACTIVE', 'PAUSED'] };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : null;
    if (cursor && !validCampaignCursor(cursor.sort, cursor.id)) throw new AppError('CURSOR_INVALID', { status: 400 });
    const values: unknown[] = [];
    const cursorClause = cursor ? ' AND (created_at,id) < ($1::timestamptz,$2::uuid)' : '';
    if (cursor) values.push(cursor.sort[0], cursor.id);
    values.push((query.limit ?? 50) + 1);
    const rows = await this.dataSource.query(
      `SELECT ${campaignColumns} FROM campaign WHERE status IN ('ACTIVE','PAUSED')${cursorClause}
       ORDER BY created_at DESC,id DESC LIMIT $${values.length}`,
      values,
    ) as CampaignRow[];
    const more = rows.length > (query.limit ?? 50);
    const items = rows.slice(0, query.limit ?? 50);
    const last = items.at(-1);
    return {
      items: items.map((row) => publicCampaignView(row)),
      more,
      ...(more && last ? { cursor: encodeKeysetCursor([last.cursor_created_at!], last.id, filters) } : {}),
    };
  }

  async internal(id: string): Promise<Record<string, unknown>> {
    const row = await this.findCampaign(this.dataSource, id);
    return {
      id: row.id,
      status: row.status,
      version: Number(row.version),
      center: row.center_latitude == null || row.center_longitude == null
        ? null
        : { lat: Number(row.center_latitude), lng: Number(row.center_longitude) },
      radius_m: row.radius_m == null ? null : Number(row.radius_m),
    };
  }

  private async page(rowsPromise: Promise<CampaignRow[]>, limit: number, filters: unknown): Promise<CampaignPage> {
    const rows = await rowsPromise;
    const more = rows.length > limit;
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items: items.map(campaignView),
      more,
      ...(more && last ? { cursor: encodeKeysetCursor([last.distance_m ?? last.cursor_created_at!], last.id, filters) } : {}),
    };
  }

  private async findCampaign(query: DataSource | EntityManager, id: string, forUpdate = false): Promise<CampaignRow> {
    const rows = await query.query(
      `SELECT ${campaignColumns} FROM campaign WHERE id=$1${forUpdate ? ' FOR UPDATE' : ''}`,
      [id],
    ) as CampaignRow[];
    if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
    return rows[0];
  }

  private async replayCampaign(manager: EntityManager, resource: ResourceRef | null, session: ReporterSession, permission: CampaignPermission): Promise<CampaignRow> {
    if (!resource || resource.type !== 'campaign') throw new AppError('INTERNAL_ERROR', { status: 500 });
    const row = await this.findCampaign(manager, resource.id);
    this.assertCampaignPermission(session, row, permission);
    return row;
  }

  private assertCreatePermission(grants: readonly Grant[]): void {
    if (!hasPermission(grants, 'CAMPAIGN_SETUP_MANAGE', { campaignId: null })) throw new AppError('FORBIDDEN', { status: 403 });
  }

  private assertCampaignPermission(session: ReporterSession, row: CampaignRow, permission: CampaignPermission): void {
    if (!hasPermission(session.grants, permission, { campaignId: row.id })) throw new AppError('FORBIDDEN', { status: 403 });
  }

  private assertVersion(row: CampaignRow, expected: number): void {
    if (Number(row.version) !== expected) {
      throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(row.version) } });
    }
  }

  private async audit(
    manager: EntityManager,
    actorId: string,
    action: string,
    id: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
    reason: string | null,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state,reason)
       VALUES ($1,$2,'campaign',$3,$4::jsonb,$5::jsonb,$6)`,
      [actorId, action, id, before ? JSON.stringify(before) : null, JSON.stringify(after), reason],
    );
  }
}
