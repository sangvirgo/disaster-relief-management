import { assertSingleP1, routePriorities, assertSingleNeedGroup } from './route-priority';
import { pendingSupplySql } from './pending-supply';
import { planVisits, selectStock, type Inventory, type PickupPlan } from './route-supply-plan';
import { missionSupplyState } from './mission-supply-state';
import { MissionRouteReplanner } from './mission-route-replanner';
import { routedOutcome, finishedMission } from './mission-route-state';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { AppError } from '@c48/technical/errors/errors';
import { IdempotencyService, canonicalRequestHash } from '@c48/technical/idempotency/idempotency';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { ReporterSessionService, type ReporterSession } from '../requests/reporter-session';
import { canAccessRequest } from '../requests/request-scope';
import { scopeSql } from '../operations/request-operations.helpers';
import { RequestOperationsService } from '../operations/request-operations.service';
import { dispatchReference } from '../operations/request-operations.team-candidates.helpers';
import { RequestClaimGuard } from '../operations/request-claims.guard';
import { MissionsCommandsService } from './missions-commands.service';
import { notifyMissionDeclined } from './missions.helpers';
import { RequestResolutionService } from '../resolution/request-resolution.service';
import { RoadRouter } from './road-router';
import { groupDiameterM, type RoutePoint } from './route-optimizer';
import type { DraftPageDto, MissionDraftDto, RouteActionDto } from './mission-routing.dto';
import { teamPhoneSql } from '../teams/teams.helpers';
import { acceptRescueStops, arrivalForecast, checkedRoad, withWindow } from './rescue-order';
type Snapshot = RoutePoint & {
  people_affected?: number | undefined;
  children_count?: number | undefined;
  elderly_count?: number | undefined;
  relief_items_text?: string | undefined;
  tracking_code: string;
  status: string;
  version: number;
  campaign_id: string;
  work_cycle: number;
  verification_revision: string;
  needs_relief_supplies: boolean;
  needs_rescue: boolean;
  category: string;
};
type DraftInput = { delivery_priority?: string; requests: Snapshot[]; origin: { latitude: number; longitude: number; captured_at: string }; team_id: string; auto_offer?: boolean };
type Plan = {
  stops: (RoutePoint & { sequence: number; tracking_code?: string; work_cycle?: number; verification_revision?: string })[];
  provider: string;
  geometry: unknown;
  legs: unknown;
  duration_s: number;
  distance_m: number;
  attribution: string;
  calculated_at: string;
  origin: DraftInput['origin'];
  supply_plan?: PickupPlan | null;
};
type Draft = {
  id: string;
  owner_user_id: string;
  campaign_id: string;
  anchor_request_id: string;
  team_id: string;
  team_name?: string;
  input: DraftInput;
  status: string;
  version: number;
  attempts: number;
  error_code: string | null;
  route_plan: Plan | null;
  mission_id: string | null;
  override_reason: string | null;
  created_at: Date;
  stamp?: string;
};
type Stop = RoutePoint & {
  id: string;
  sequence: number;
  request_id: string | null;
  work_cycle: number | null;
  verification_revision: string | null;
  location: { latitude: number; longitude: number };
  status: string;
  outcome_note: string | null;
  version: number;
};

export const routingError = (code: string, message: string, status = 409) => new AppError(code, { status, userMessage: message });
const routeReference = (requests: Snapshot[], anchorId: string) =>
  dispatchReference(requests.find(row => row.id === anchorId)!, requests).id;

const terminal = ['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'];
/** TypeORM PostgreSQL UPDATE returns [rows, affected], while INSERT/SELECT return rows. */
export function returnedRows<T>(result: unknown): T[] {
  const value = result as unknown[];
  return (Array.isArray(value[0]) && typeof value[1] === 'number' ? value[0] : value) as T[];
}

@Injectable()
export class MissionRoutingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MissionRoutingService.name);
  private timer?: ReturnType<typeof setInterval>;
  private working = false;
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly sessions: ReporterSessionService,
    private readonly idempotency: IdempotencyService,
    private readonly router: RoadRouter,
    private readonly operations: RequestOperationsService,
    private readonly commands: MissionsCommandsService,
    private readonly claims: RequestClaimGuard,
    private readonly replanner: MissionRouteReplanner,
    private readonly resolutions: RequestResolutionService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      void this.tick().catch(() => this.logger.warn('MISSION_ROUTE_JOB_FAILED'));
    }, 2000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async nearby(id: string, query: DraftPageDto, request: Request) {
    const session = await this.sessions.require(request);
    const source = await this.readSource(id, session);
    if (!source.campaign_id) {
      const paused = await this.db.query(`SELECT 1 FROM campaign WHERE status='PAUSED'
        AND ST_DWithin(center,ST_SetSRID(ST_MakePoint($1,$2),4326)::geography,radius_m) LIMIT 1`, [source.longitude, source.latitude]) as unknown[];
      return { items: [], more: false,
        grouping_reason: paused.length ? 'CAMPAIGN_PAUSED' : 'CAMPAIGN_REQUIRED' };
    }
    const filters = { route: 'nearby-mission', id, user: session.userId, campaign: source.campaign_id };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    // No straight-line group limit (2026-12-15): any open SOS of the same campaign, category and need, nearest first.
    const values: unknown[] = [id, source.campaign_id, source.category, source.longitude, source.latitude];
    const scope = scopeSql(session.grants, 'REQUEST_DETAIL_READ', values, 'r');
    const needsRescueIndex = values.push(Boolean(source.needs_rescue));
    const needsReliefIndex = values.push(Boolean(source.needs_relief_supplies));
    const distanceIndex = values.push(cursor?.sort[0] ?? null);
    const idIndex = values.push(cursor?.id ?? null);
    const maxIndex = values.push((query.limit ?? 20) + 1);
    const rows = (await this.db.query(
      `WITH candidates AS (SELECT r.id,COALESCE(r.dispatch_code,r.tracking_code) AS tracking_code,r.status,r.priority,r.version,r.incident_category_code AS category,
        s.people_affected,r.handled_by,r.handled_at,
        round(ST_Distance(s.location,ST_SetSRID(ST_MakePoint($4,$5),4326)::geography)::numeric,1)::float8 AS distance_m,
        round(ST_Y(s.location::geometry)::numeric,3)::float8 AS latitude,
        round(ST_X(s.location::geometry)::numeric,3)::float8 AS longitude,
        EXISTS(SELECT 1 FROM mission_request_projection m WHERE m.request_id=r.id AND m.work_cycle=r.work_cycle
          AND m.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')) AS assigned,
        EXISTS(SELECT 1 FROM request_event e WHERE e.request_id=r.id AND e.event_type='REPORTER_SUPPLEMENT'
          AND e.payload->>'pending_review'='true' AND NOT EXISTS(SELECT 1 FROM request_event v WHERE v.request_id=r.id
            AND v.event_type='SUPPLEMENT_REVIEW' AND v.payload->>'reviewed_event_id'=e.id::text)) AS pending_supplement
      FROM assistance_request r JOIN request_subject s ON s.request_id=r.id
      WHERE r.id<>$1 AND r.campaign_id=$2 AND r.incident_category_code=$3 AND r.canonical_request_id IS NULL
        AND r.needs_rescue=$${needsRescueIndex} AND r.needs_relief_supplies=$${needsReliefIndex}
        AND r.status IN ('SUBMITTED','VERIFYING','VERIFIED','TRIAGED') AND ${scope})
      SELECT * FROM candidates WHERE ($${distanceIndex}::float8 IS NULL OR (distance_m,id)>($${distanceIndex}::float8,$${idIndex}::uuid))
      ORDER BY distance_m,id LIMIT $${maxIndex}`,
      values,
    )) as Array<Record<string, unknown>>;
    const filtered = rows;
    const page = filtered.slice(0, query.limit ?? 20);
    const last = page.at(-1);
    return {
      items: page.map((row) => ({
        ...row,
        approx_location: { latitude: row.latitude, longitude: row.longitude },
        selectable:
          row.status === 'TRIAGED' &&
          Boolean(row.priority) &&
          !row.assigned &&
          !row.pending_supplement &&
          (!row.handled_by || row.handled_by === session.userId || Date.parse(String(row.handled_at)) < Date.now() - 15 * 60_000),
      })),
      more: filtered.length > page.length,
      ...(filtered.length > page.length && last ? { cursor: encodeKeysetCursor([Number(last.distance_m)], String(last.id), filters) } : {}),
    };
  }

  private async readSource(id: string, session: ReporterSession): Promise<Snapshot> {
    const rows = (await this.db.query(
      `SELECT r.id,COALESCE(r.dispatch_code,r.tracking_code) AS tracking_code,r.status,r.priority,r.version,r.campaign_id,r.work_cycle,
      r.verification_revision,r.needs_rescue,r.needs_relief_supplies,r.incident_category_code AS category,
      ST_Y(s.location::geometry) AS latitude,ST_X(s.location::geometry) AS longitude
      FROM assistance_request r JOIN request_subject s ON s.request_id=r.id WHERE r.id=$1`,
      [id],
    )) as Snapshot[];
    if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
    if (!canAccessRequest(session, 'REQUEST_DETAIL_READ', rows[0])) throw new AppError('FORBIDDEN', { status: 403 });
    return { ...rows[0], kind: 'SOS' };
  }

  private async snapshot(
    ids: string[],
    session: ReporterSession,
    anchorId: string,
    deliveryPriority: string | undefined,
    manager: Pick<DataSource | EntityManager, 'query'> = this.db,
    lock = false,
  ) {
    const rows = (await manager.query(
      `SELECT r.id,COALESCE(r.dispatch_code,r.tracking_code) AS tracking_code,r.status,r.priority,r.version,r.campaign_id,r.work_cycle,
      r.verification_revision,r.needs_rescue,r.needs_relief_supplies,r.incident_category_code AS category,
      e.payload->'approved_facts' AS facts,r.relief_items_text,r.reporter_declared_danger,
      (extract(epoch from r.received_at)*1000)::float8 AS received_ms,
      (SELECT v->'rescue_window' FROM mission_stop ms JOIN mission m ON m.id=ms.mission_id
       LEFT JOIN mission_route_revision rev ON rev.mission_id=m.id AND rev.revision=1
       CROSS JOIN LATERAL jsonb_array_elements(coalesce(rev.plan,m.route_plan)->'stops') v
       WHERE ms.request_id=r.id AND ms.work_cycle=r.work_cycle AND v->>'id'=r.id::text
         AND v->'rescue_window'->>'due_ms' IS NOT NULL AND v->'rescue_window'->>'preview_travel_ms' IS NULL
       ORDER BY (v->'rescue_window'->>'due_ms')::bigint LIMIT 1) AS rescue_window,
      ${pendingSupplySql} AS delivery_only,
      EXISTS(SELECT 1 FROM mission_request_projection m WHERE m.request_id=r.id AND m.work_cycle=r.work_cycle
        AND m.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')) AS assigned,
      EXISTS(SELECT 1 FROM request_event u WHERE u.request_id=r.id AND u.event_type='REPORTER_SUPPLEMENT'
        AND u.payload->>'pending_review'='true' AND NOT EXISTS(SELECT 1 FROM request_event v WHERE v.request_id=r.id
          AND v.event_type='SUPPLEMENT_REVIEW' AND v.payload->>'reviewed_event_id'=u.id::text)) AS pending
      FROM assistance_request r LEFT JOIN request_event e ON e.id=r.verification_revision
      WHERE r.id=ANY($1::uuid[]) ORDER BY r.id ${lock ? 'FOR UPDATE OF r' : ''}`,
      [ids],
    )) as Array<Snapshot & { facts: { location?: { coordinates: number[] };people_affected?:number;children_count?:number;elderly_count?:number;relief_items_text?:string;description?:string }; assigned: boolean; pending: boolean }>;
    if (rows.length !== ids.length) throw new AppError('NOT_FOUND', { status: 404 });
    for (const row of rows) {
      if (!canAccessRequest(session, 'MISSION_ASSIGN', row)) throw new AppError('FORBIDDEN', { status: 403 });
      if (row.status !== 'TRIAGED' || !row.priority || !row.verification_revision || row.pending || row.assigned)
        throw routingError('ROUTE_REQUEST_NOT_READY', 'Có SOS chưa sẵn sàng hoặc đã được giao nhiệm vụ. Vui lòng làm mới nhóm.');
      const at = row.facts?.location?.coordinates;
      if (!at || !at.every(Number.isFinite)) throw routingError('ROUTE_LOCATION_REQUIRED', 'SOS chưa có vị trí đã xác minh.');
      row.longitude = at[0]!;
      row.latitude = at[1]!;
      row.kind = 'SOS';
      if (row.delivery_only && row.needs_relief_supplies) {
        row.needs_rescue = false;
        row.reporter_declared_danger = false;
      }
      row.people_affected = row.facts.people_affected;
      row.children_count = row.facts.children_count;
      row.elderly_count = row.facts.elderly_count;
      row.relief_items_text = (row.facts.relief_items_text?.trim() || row.relief_items_text?.trim() || row.facts.description)?.slice(0, 500);
    }
    if (!rows[0]?.campaign_id)
      throw routingError('ROUTE_CAMPAIGN_REQUIRED', 'SOS chưa thuộc chiến dịch nên chưa tính tuyến được. Hãy giao ngay cho đội.');
    if (new Set(rows.map((r) => r.campaign_id)).size !== 1 || new Set(rows.map((r) => r.category)).size !== 1)
      throw routingError('ROUTE_GROUP_INVALID', 'Các SOS phải cùng loại sự cố và cùng chiến dịch.');
    // Rescue and relief run as separate routes: a rescue route never stops at a warehouse.
    assertSingleNeedGroup(rows);
    const effective = routePriorities(rows, anchorId, deliveryPriority);
    assertSingleP1(effective);
    return effective.map(({ facts: _facts, assigned: _assigned, pending: _pending, ...row }) => row);
  }

  async create(dto: MissionDraftDto, key: string, request: Request) {
    const session = await this.sessions.require(request);
    if (!dto.request_ids.includes(dto.anchor_request_id)) throw routingError('ROUTE_GROUP_INVALID', 'Nhóm phải bao gồm SOS đang xem.', 400);
    let rankId: string | undefined;
    let suggestedTeamId: string | null = null;
    let rankingError: unknown;
    try {
      const snapshots = await this.snapshot(dto.request_ids, session, dto.anchor_request_id, dto.delivery_priority);
      rankId = routeReference(snapshots, dto.anchor_request_id);
      suggestedTeamId = await this.suggestedTeam(dto.anchor_request_id, dto.request_ids, dto.team_id, session, dto.delivery_priority);
    } catch (cause) {
      rankingError = cause;
    }
    return this.idempotency.execute(this.db, {
      scopeKey: `response.route-draft:${session.userId}`,
      command: 'response.mission-drafts.create',
      key,
      requestHash: canonicalRequestHash(dto),
      execute: async (manager) => {
        if (rankingError) throw rankingError;
        const snapshots = await this.snapshot(dto.request_ids, session, dto.anchor_request_id, dto.delivery_priority, manager, true);
        if (routeReference(snapshots, dto.anchor_request_id) !== rankId)
          throw routingError('ROUTE_STALE', 'Mức ưu tiên của nhóm đã thay đổi. Vui lòng tải lại đội phù hợp.');
        if (dto.team_id !== suggestedTeamId && !dto.override_reason?.trim())
          throw new AppError('OVERRIDE_REASON_REQUIRED', { status: 400 });
        const positions = (await manager.query(
          `SELECT ST_Y(location::geometry) AS latitude,ST_X(location::geometry) AS longitude,captured_at
          FROM team_position WHERE team_id=$1 AND captured_at BETWEEN now()-interval '30 minutes' AND now()`,
          [dto.team_id],
        )) as DraftInput['origin'][];
        if (!positions[0]) throw routingError('ROUTE_ORIGIN_REQUIRED', 'Đội cần cập nhật vị trí GPS trước khi tính tuyến.');
        if (dto.auto_offer) {
          const [existing] = await manager.query(
            `SELECT * FROM mission_draft WHERE owner_user_id=$1 AND anchor_request_id=$2 AND team_id=$3
               AND input @> '{"auto_offer":true}' AND status IN ('QUEUED','COMPUTING','READY')
               AND input->>'delivery_priority' IS NOT DISTINCT FROM $6::text AND input->'requests' @> $4::jsonb AND jsonb_array_length(input->'requests')=$5
               ORDER BY created_at DESC LIMIT 1`,
            [session.userId, dto.anchor_request_id, dto.team_id,
              JSON.stringify(snapshots.map(({ id, version }) => ({ id, version }))), snapshots.length, dto.delivery_priority ?? null],
          ) as Draft[];
          if (existing) return { status: 202, value: this.draftView(existing), resource: { type: 'mission_draft', id: existing.id } };
        }
        const input: DraftInput = {
          ...(dto.delivery_priority ? { delivery_priority: dto.delivery_priority } : {}),
          requests: snapshots, origin: positions[0], team_id: dto.team_id,
          ...(dto.auto_offer ? { auto_offer: true } : {}),
        };
        const [draft] = (await manager.query(
          `INSERT INTO mission_draft(owner_user_id,campaign_id,anchor_request_id,team_id,input,override_reason)
          VALUES($1,$2,$3,$4,$5::jsonb,$6) RETURNING *`,
          [
            session.userId,
            snapshots[0]!.campaign_id,
            dto.anchor_request_id,
            dto.team_id,
            JSON.stringify(input),
            dto.override_reason?.trim() || null,
          ],
        )) as Draft[];
        return { status: 202, value: this.draftView(draft!), resource: { type: 'mission_draft', id: draft!.id } };
      },
      replay: async (manager, resource) => this.draftView(await this.loadDraft(resource!.id, session, manager)),
    }).then(result => {
      if (dto.auto_offer) void this.tick().catch(() => this.logger.warn('MISSION_ROUTE_JOB_FAILED'));
      return result;
    });
  }

  private async suggestedTeam(anchorId: string, requestIds: string[], teamId: string, session: ReporterSession, deliveryPriority?: string): Promise<string | null> {
    const candidates = await this.operations.teamCandidatesForSession(anchorId, session, {
      group_ids: requestIds.filter(id => id !== anchorId),
      ...(deliveryPriority ? { delivery_priority: deliveryPriority } : {}),
    }) as {
      items: Array<{ team: { id: string }; suggested: boolean }>;
    };
    if (!candidates.items.some(({ team }) => team.id === teamId)) {
      const busy = await this.db.query(`SELECT 1 FROM rescue_team WHERE id=$1 AND transfer_duty_id IS NOT NULL UNION ALL SELECT 1 FROM mission WHERE team_id=$1 AND status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE') LIMIT 1`, [teamId]);
      if (busy.length) throw new AppError('TEAM_BUSY', { status: 409 });
      throw new AppError('TEAM_NOT_ELIGIBLE', { status: 409 });
    }
    return candidates.items.find(({ suggested }) => suggested)?.team.id ?? null;
  }

  private async loadDraft(id: string, session: ReporterSession, db: Pick<DataSource | EntityManager, 'query'> = this.db, lock = false) {
    const [row] = (await db.query(`
      SELECT d.*, t.name AS team_name FROM mission_draft d JOIN rescue_team t ON t.id=d.team_id
       WHERE d.id=$1 ${lock ? 'FOR UPDATE OF d' : ''}`, [id])) as Draft[];
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    if (row.owner_user_id !== session.userId || !canAccessRequest(session, 'MISSION_ASSIGN', row))
      throw new AppError('FORBIDDEN', { status: 403 });
    return row;
  }
  private draftView(row: Draft) {
    return {
      id: row.id,
      campaign_id: row.campaign_id,
      anchor_request_id: row.anchor_request_id,
      team_id: row.team_id,
      team_name: row.team_name ?? null,
      auto_offer: Boolean(row.input.auto_offer),
      status: row.status,
      version: row.version,
      error_code: row.error_code,
      mission_id: row.mission_id,
      created_at: row.created_at,
      requests: routePriorities(row.input.requests, row.anchor_request_id, row.input.delivery_priority).map((r) => ({ id: r.id, tracking_code: r.tracking_code, priority: r.priority })),
      route: row.route_plan,
    };
  }
  async detail(id: string, request: Request) {
    return this.draftView(await this.loadDraft(id, await this.sessions.require(request)));
  }
  async list(query: DraftPageDto, request: Request) {
    const session = await this.sessions.require(request);
    const filters = { route: 'mission-drafts', owner: session.userId, anchor: query.anchor_request_id ?? null };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const values: unknown[] = [
      session.userId,
      query.anchor_request_id ?? null,
      cursor?.sort[0] ?? null,
      cursor?.id ?? null,
      (query.limit ?? 20) + 1,
    ];
    const scope = scopeSql(session.grants, 'MISSION_ASSIGN', values, 'd');
    const found = (await this.db.query(
      `SELECT d.*,t.name AS team_name,to_char(d.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp
      FROM mission_draft d JOIN rescue_team t ON t.id=d.team_id WHERE d.owner_user_id=$1 AND ${scope} AND ($2::uuid IS NULL OR d.anchor_request_id=$2)
      AND ($3::timestamptz IS NULL OR (d.created_at,d.id)<($3::timestamptz,$4::uuid))
      ORDER BY d.created_at DESC,d.id DESC LIMIT $5`,
      values,
    )) as Draft[];
    const items = found.slice(0, query.limit ?? 20);
    const last = items.at(-1);
    return {
      items: items.map((d) => this.draftView({ ...d, route_plan: null })),
      more: found.length > items.length,
      ...(found.length > items.length && last ? { cursor: encodeKeysetCursor([last.stamp!], last.id, filters) } : {}),
    };
  }

  async retry(id: string, version: number, key: string, request: Request) {
    const session = await this.sessions.require(request);
    return this.idempotency.execute(this.db, {
      scopeKey: `response.draft:${id}:${session.userId}`,
      command: 'response.draft.retry',
      key,
      requestHash: canonicalRequestHash({ version }),
      execute: async (manager) => {
        const row = await this.loadDraft(id, session, manager, true);
        if (row.version !== version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        if (row.input.auto_offer || !['FAILED', 'READY'].includes(row.status)) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const snapshots = await this.snapshot(
          row.input.requests.map((r) => r.id),
          session,
          row.anchor_request_id,
          row.input.delivery_priority,
          manager,
          true,
        );
        const [origin] = await manager.query(
          `SELECT ST_Y(location::geometry) AS latitude,ST_X(location::geometry) AS longitude,captured_at
          FROM team_position WHERE team_id=$1 AND captured_at BETWEEN now()-interval '30 minutes' AND now()`,
          [row.team_id],
        );
        if (!origin) throw routingError('ROUTE_ORIGIN_REQUIRED', 'Đội cần cập nhật vị trí GPS trước khi tính tuyến.');
        const [updated] = returnedRows<Draft>(
          await manager.query(
            `UPDATE mission_draft SET status='QUEUED',attempts=0,error_code=NULL,retry_at=NULL,
          input=$2::jsonb,route_plan=NULL,version=version+1,updated_at=now() WHERE id=$1 RETURNING *`,
            [id, JSON.stringify({ ...row.input, requests: snapshots, origin })],
          ),
        );
        return { status: 202, value: this.draftView(updated!), resource: { type: 'mission_draft', id } };
      },
      replay: async (manager, resource) => this.draftView(await this.loadDraft(resource!.id, session, manager)),
    });
  }

  async tick() {
    if (this.working) return;
    this.working = true;
    let row: Draft | undefined;
    const token = randomUUID();
    try {
      const [ready] = await this.db.query(
        `SELECT * FROM mission_draft WHERE status='READY' AND input @> '{"auto_offer":true}'
           ORDER BY created_at,id LIMIT 1`,
      ) as Draft[];
      if (ready) {
        await this.offerWhenReady(ready);
        return;
      }
      [row] = returnedRows<Draft>(
        await this.db.query(
          `UPDATE mission_draft SET status='COMPUTING',claim_token=$1,claimed_at=now(),attempts=attempts+1
        WHERE id=(SELECT id FROM mission_draft WHERE (status='QUEUED' AND (retry_at IS NULL OR retry_at<=now()))
          OR (status='COMPUTING' AND claimed_at<now()-interval '3 minutes') ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING *`,
          [token],
        ),
      );
      if (!row) { await this.replanner.tick(); return; }
      const { delivery_priority } = row.input;
      const anchorId = row.anchor_request_id;
      const requests = routePriorities(row.input.requests, anchorId, delivery_priority);
      assertSingleP1(requests);
      // External (coordinator-reported) teams bring their own supplies: no warehouse stop and no pickup.
      const [team] = (await this.db.query('SELECT reporting_mode FROM rescue_team WHERE id=$1', [row.team_id])) as { reporting_mode: string }[];
      const external = team?.reporting_mode === 'COORDINATOR';
      const supplies = external ? [] : requests.filter(r => r.needs_relief_supplies);
      let stock: Inventory | null = null;
      if (supplies.length) {
        try { stock = await this.supplyPlan(row.campaign_id, supplies); }
        catch (error) {
          if (supplies.some(r => !r.needs_rescue) || !(error instanceof Error) ||
              !['SUPPLY_NO_STOCK', 'SUPPLY_NEEDS_UNCONFIRMED'].includes(error.message)) throw error;
        }
      }
      const { stops, supplyPlan, result } = await planVisits(requests, stock, external,
        points => this.router.matrix([row!.input.origin, ...points]));
      const { chosen, road } = await checkedRoad(stops, result.baseline, path => this.router.route([row!.input.origin, ...path]));
      const ordered = arrivalForecast(chosen, road.legs).map((p, index) => ({
        ...(chosen.length === 1 && p.needs_rescue ? withWindow(p, Number(road.duration_s), Date.now()) : p),
        sequence: index + 1,
      }));
      const plan = { ...road, stops: ordered, calculated_at: new Date().toISOString(), origin: row.input.origin, supply_plan: supplyPlan };
      const readyVersion = await this.db.transaction(async (manager) => {
        const updated = returnedRows<{ id: string; version: number }>(
          await manager.query(
            `UPDATE mission_draft SET status='READY',route_plan=$3::jsonb,error_code=NULL,
          updated_at=now(),version=version+1 WHERE id=$1 AND claim_token=$2 AND status='COMPUTING' RETURNING id,version`,
            [row!.id, token, JSON.stringify(plan)],
          ),
        );
        if (updated[0] && !row!.input.auto_offer)
          await manager.query(
            `INSERT INTO notice(recipient_user_id,source_id,source_version,notice_type,payload)
          VALUES($1,$2,$3,'MISSION_ROUTE_READY',$4::jsonb) ON CONFLICT DO NOTHING`,
            [
              row!.owner_user_id,
              row!.id,
              updated[0].version,
              JSON.stringify({
                text_code: 'MISSION_ROUTE_READY',
                draft_id: row!.id,
                campaign_id: row!.campaign_id,
                request_id: row!.anchor_request_id,
                message: `Tuyến đường cho nhiệm vụ ${requests.length} SOS đã sẵn sàng.`,
              }),
            ],
          );
        return updated[0]?.version;
      });
      if (row.input.auto_offer && readyVersion) await this.offerWhenReady({ ...row, version: readyVersion });
    } catch (cause) {
      if (row) {
        const code = cause instanceof AppError ? cause.code : cause instanceof Error && /^[A-Z_]+$/.test(cause.message) ? cause.message : 'ROUTING_UNAVAILABLE';
        await this.db.transaction(async (manager) => {
          const [failed] = returnedRows<{ status: string; version: number }>(
            await manager.query(
              `UPDATE mission_draft SET status=CASE WHEN NOT (input @> '{"auto_offer":true}') AND attempts<3 AND $3 IN ('ROUTING_UNAVAILABLE','ROUTE_NOT_FOUND') THEN 'QUEUED' ELSE 'FAILED' END,
            retry_at=now()+interval '20 seconds',error_code=$3,version=version+1,updated_at=now()
            WHERE id=$1 AND claim_token=$2 AND status='COMPUTING' RETURNING status,version`,
              [row!.id, token, code],
            ),
          );
          if (failed?.status === 'FAILED')
            await manager.query(
              `INSERT INTO notice(recipient_user_id,source_id,source_version,notice_type,payload)
            VALUES($1,$2,$3,'MISSION_ROUTE_FAILED',$4::jsonb) ON CONFLICT DO NOTHING`,
              [
                row!.owner_user_id,
                row!.id,
                failed.version,
                JSON.stringify({
                  draft_id: row!.id,
                  request_id: row!.anchor_request_id,
                  campaign_id: row!.campaign_id,
                  message: 'Chưa tính được tuyến nhiệm vụ. Mở hồ sơ để kiểm tra.',
                }),
              ],
            );
        });
      } else throw cause;
    } finally {
      this.working = false;
    }
  }

  private async offerWhenReady(draft: Draft) {
    try {
      const grants = (await this.sessions.requestCoordinatorGrants(draft.campaign_id))
        .filter(grant => grant.user_id === draft.owner_user_id);
      await this.offerForSession(draft.id, draft.version, draft.id, { userId: draft.owner_user_id, grants }, true);
    } catch (cause) {
      const code = cause instanceof AppError ? cause.code : 'INTERNAL_ERROR';
      await this.db.transaction(async manager => {
        const [failed] = returnedRows<{ version: number }>(await manager.query(
          `UPDATE mission_draft SET status='FAILED',error_code=$3,version=version+1,updated_at=now()
             WHERE id=$1 AND version=$2 AND status='READY' RETURNING version`,
          [draft.id, draft.version, code],
        ));
        if (!failed) return;
        await manager.query(
          `INSERT INTO notice(recipient_user_id,source_id,source_version,notice_type,payload)
            VALUES($1,$2,$3,'MISSION_ROUTE_FAILED',$4::jsonb) ON CONFLICT DO NOTHING`,
          [draft.owner_user_id, draft.id, failed.version, JSON.stringify({
            draft_id: draft.id, request_id: draft.anchor_request_id, campaign_id: draft.campaign_id,
            message: 'Đã lưu tuyến đường nhưng chưa giao được nhiệm vụ. Mở hồ sơ để kiểm tra.',
          })],
        );
      });
    }
  }

  private async supplyPlan(
    campaignId: string,
    requests: Snapshot[],
  ): Promise<Inventory | null> {
    const token = await this.sessions.serviceToken('logistics');
    const base = process.env.LOGISTICS_BASE_URL || 'http://logistics-api:3003';
    const response = await fetch(`${base}/api/v1/logistics/internal/mission-routing/preview`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        campaign_id: campaignId,
        latitude: requests[0]!.latitude,
        longitude: requests[0]!.longitude,
        requests: requests.map((r) => ({ request_id: r.id, work_cycle: r.work_cycle,people_affected:r.people_affected,children_count:r.children_count,elderly_count:r.elderly_count,relief_items_text:r.relief_items_text })),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const result = (await response.json()) as Inventory & { code?: string };
    if (response.ok && !result.targets?.length) return null;
    if (!response.ok || !result.warehouse?.location) throw new Error(result.code || 'SUPPLY_PLAN_UNAVAILABLE');
    return result;
  }

  async offer(id: string, version: number, key: string, request: Request) {
    return this.offerForSession(id, version, key, await this.sessions.require(request));
  }

  private async offerForSession(id: string, version: number, key: string, session: ReporterSession, autoOffer = false) {
    const preview = await this.loadDraft(id, session);
    let stockError: unknown;
    if (preview.status === 'READY' && preview.route_plan?.supply_plan) {
      // A draft prepared with a warehouse stop is no longer valid for an external team.
      const [team] = (await this.db.query('SELECT reporting_mode FROM rescue_team WHERE id=$1', [preview.team_id])) as { reporting_mode: string }[];
      if (team?.reporting_mode === 'COORDINATOR') {
        stockError = routingError('ROUTE_STALE', 'Đội ngoài hệ thống tự lo vật tư. Vui lòng tính lại tuyến.');
      } else try {
        const inventory = await this.supplyPlan(
          preview.campaign_id,
          preview.input.requests.filter(r => r.needs_relief_supplies),
        );
        const planned = preview.route_plan.supply_plan;
        const candidate = inventory?.candidates?.find(c => c.id === planned.warehouse.id);
        if (inventory?.candidates && (!candidate || planned.targets.some(t =>
          !t.lines.some(line => Number(candidate.available[line.item_id]) > 0)))) {
          stockError = routingError('ROUTE_STALE', 'Kho không còn hàng phù hợp. Vui lòng tính lại tuyến.');
        }
        const fresh = selectStock(inventory, planned.warehouse.id, planned.targets.map(t => t.request_id));
        if (canonicalRequestHash(fresh) !== canonicalRequestHash(preview.route_plan.supply_plan))
          stockError = routingError('ROUTE_STALE', 'Phương án lấy hàng đã thay đổi. Vui lòng tính lại tuyến.');
      } catch {
        stockError = routingError('SUPPLY_PLAN_UNAVAILABLE', 'Chưa kiểm tra được hàng tại kho. Vui lòng thử lại.', 503);
      }
    }
    const plannedRequests = routePriorities(preview.input.requests, preview.anchor_request_id, preview.input.delivery_priority);
    const rankId = routeReference(plannedRequests, preview.anchor_request_id);
    let suggestedTeamId: string | null = null;
    let rankingError: unknown;
    if (preview.status === 'READY') {
      try {
        suggestedTeamId = await this.suggestedTeam(preview.anchor_request_id, plannedRequests.map(row => row.id),
          preview.team_id, session, preview.input.delivery_priority);
      } catch (cause) {
        rankingError = cause;
      }
    }
    return this.idempotency.execute(this.db, {
      scopeKey: `response.draft:${id}:${session.userId}`,
      command: 'response.draft.offer',
      key,
      requestHash: canonicalRequestHash({ version }),
      databaseErrorMappings: { unique: { mission_team_one_active_uq: 'TEAM_BUSY' } },
      execute: async (manager) => {
        if (stockError) throw stockError;
        const draft = await this.loadDraft(id, session, manager, true);
        if (draft.version !== version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        if (Boolean(draft.input.auto_offer) !== autoOffer || draft.status !== 'READY' || !draft.route_plan)
          throw routingError('ROUTE_NOT_READY', 'Tuyến đường chưa sẵn sàng để giao nhiệm vụ.');
        assertSingleP1(draft.route_plan.stops);
        if (Date.now() - Date.parse(draft.route_plan.calculated_at) > 15 * 60_000)
          throw routingError('ROUTE_STALE', 'Tuyến đã cũ. Vui lòng tính lại trước khi giao.');
        const campaign = await manager.query("SELECT status FROM campaign WHERE id=$1 AND status='ACTIVE' FOR SHARE", [draft.campaign_id]);
        if (!campaign.length) throw routingError('ROUTE_STALE', 'Chiến dịch không còn hoạt động.');
        const [position] = await manager.query(
          `SELECT ST_Y(location::geometry) AS latitude,ST_X(location::geometry) AS longitude
          FROM team_position WHERE team_id=$1 AND captured_at BETWEEN now()-interval '30 minutes' AND now()`,
          [draft.team_id],
        );
        if (!position || groupDiameterM([position, draft.input.origin]) > 500)
          throw routingError('ROUTE_STALE', 'Vị trí đội đã thay đổi hoặc quá cũ. Vui lòng tính lại tuyến.');
        const current = await this.snapshot(
          draft.input.requests.map((r) => r.id),
          session,
          draft.anchor_request_id,
          draft.input.delivery_priority,
          manager,
          true,
        );
        for (const row of current) {
          const old = draft.input.requests.find((r) => r.id === row.id)!;
          const plannedStop = draft.route_plan.stops.find(stop => stop.kind === 'SOS' && stop.id === row.id);
          if (!plannedStop || plannedStop.priority !== row.priority || row.version !== old.version || row.verification_revision !== old.verification_revision || row.work_cycle !== old.work_cycle)
            throw routingError('ROUTE_STALE', 'Thông tin SOS đã thay đổi. Vui lòng tính lại tuyến.');
          await this.claims.assertCanCoordinate(manager, row.id, session, 'response.missions.offer');
        }
        if (routeReference(current, draft.anchor_request_id) !== rankId)
          throw routingError('ROUTE_STALE', 'Mức ưu tiên của nhóm đã thay đổi. Vui lòng tải lại đội phù hợp.');
        if (rankingError) throw rankingError;
        const root = current.find((r) => r.id === draft.anchor_request_id)!;
        const result = await this.commands.offerInTransaction(
          manager,
          root.id,
          {
            team_id: draft.team_id,
            expected_version: root.version,
            ...(draft.override_reason ? { override_reason: draft.override_reason } : {}),
          },
          session,
          suggestedTeamId,
          rankId,
        );
        const missionId = result.value.id;
        await manager.query('UPDATE mission SET is_routed=true,route_plan=$2::jsonb WHERE id=$1', [
          missionId,
          JSON.stringify(draft.route_plan),
        ]);
        const delivers = draft.route_plan.stops.some(p => p.kind === 'SOS' && !p.deferred_supply &&
          current.some(r => r.id === p.id && r.needs_relief_supplies));
        const missionKind = delivers ? (current.some(r => r.needs_rescue) ? 'COMBINED' : 'DELIVERY') : 'RESCUE';
        await manager.query('UPDATE mission SET mission_kind=$2 WHERE id=$1', [missionId, missionKind]);
        for (const point of draft.route_plan.stops) {
          const row = point.kind === 'SOS' ? current.find((r) => r.id === point.id)! : null;
          await manager.query(
            `INSERT INTO mission_stop(mission_id,sequence,kind,request_id,work_cycle,verification_revision,warehouse_id,location,priority)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`,
            [
              missionId,
              point.sequence,
              point.kind,
              row?.id ?? null,
              row?.work_cycle ?? null,
              row?.verification_revision ?? null,
              point.kind === 'WAREHOUSE' ? point.id : null,
              JSON.stringify({ latitude: point.latitude, longitude: point.longitude }),
              point.priority ?? row?.priority ?? null,
            ],
          );
          if (row && row.id !== root.id) {
            await manager.query(
              `UPDATE assistance_request SET status='DISPATCHED',attribution_locked_at=coalesce(attribution_locked_at,now()),version=version+1 WHERE id=$1`,
              [row.id],
            );
            await manager.query(
              `INSERT INTO request_event(request_id,actor_user_id,event_type,visibility,from_status,to_status,payload)
              VALUES($1,$2,'MISSION_OFFERED','STAFF',$3,'DISPATCHED',$4::jsonb)`,
              [row.id, session.userId, row.status, JSON.stringify({ mission_id: missionId, route_stop: true })],
            );
          }
        }
        await manager.query(`UPDATE mission_draft SET status='OFFERED',mission_id=$2,version=version+1,updated_at=now() WHERE id=$1`, [
          id,
          missionId,
        ]);
        if (autoOffer) await manager.query(
          `INSERT INTO notice(recipient_user_id,source_id,source_version,notice_type,payload)
            VALUES($1,$2,$3,'MISSION_ROUTE_READY',$4::jsonb) ON CONFLICT DO NOTHING`,
          [session.userId, id, draft.version + 1, JSON.stringify({
            draft_id: id, mission_id: missionId, request_id: root.id, campaign_id: draft.campaign_id,
            message: 'Đã lưu tuyến và giao nhiệm vụ cho đội cứu hộ.',
          })],
        );
        return { status: 201, value: { ...result.value, mission_kind: missionKind, is_routed: true }, resource: { type: 'mission', id: missionId } };
      },
      replay: async (manager, resource) => {
        await this.loadDraft(id, session, manager);
        const [mission] = await manager.query('SELECT id,status,version,team_id FROM mission WHERE id=$1', [resource!.id]);
        return { ...mission, is_routed: true };
      },
    });
  }

  async route(id: string, request: Request) {
    const session = await this.sessions.require(request);
    const [mission] = await this.db.query(
      `SELECT m.*,r.campaign_id FROM mission m JOIN assistance_request r ON r.id=m.request_id WHERE m.id=$1`,
      [id],
    );
    if (!mission) throw new AppError('NOT_FOUND', { status: 404 });
    const members = await this.db.query('SELECT tm.member_role,t.status FROM team_member tm JOIN rescue_team t ON t.id=tm.team_id WHERE tm.team_id=$1 AND tm.user_id=$2 AND tm.left_at IS NULL', [
      mission.team_id,
      session.userId,
    ]);
    const staff = canAccessRequest(session, 'REQUEST_DETAIL_READ', mission);
    if (!staff && !members.length) throw new AppError('FORBIDDEN', { status: 403 });
    const [initial] = Number(mission.route_revision) > 1
      ? await this.db.query('SELECT plan FROM mission_route_revision WHERE mission_id=$1 AND revision=1', [id])
      : [];
    const stops = await this.db.query(
      `SELECT s.*,COALESCE(r.dispatch_code,r.tracking_code) AS tracking_code,r.status AS request_status,r.work_cycle AS request_work_cycle,e.payload->'approved_facts' AS facts,
      (SELECT max(ev.occurred_at) FROM mission_stop_event ev
        WHERE ev.stop_id=s.id AND ev.to_status='ON_SCENE') AS arrived_at,
      (SELECT next.status FROM mission_request_projection next JOIN mission follow ON follow.id=next.id
        WHERE next.request_id=s.request_id AND next.work_cycle=s.work_cycle AND next.id<>s.mission_id
          AND next.created_at>=s.completed_at AND next.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE','COMPLETED')
          AND (next.mission_kind='DELIVERY' OR follow.route_plan->'stops' @> jsonb_build_array(jsonb_build_object('id',s.request_id,'delivery_only',true))
            OR EXISTS (SELECT 1 FROM mission_route_revision rev WHERE rev.mission_id=next.id AND rev.revision=1
              AND rev.plan->'stops' @> jsonb_build_array(jsonb_build_object('id',s.request_id,'delivery_only',true))))
        ORDER BY next.created_at DESC,next.id DESC LIMIT 1) AS followup_status,
      ${pendingSupplySql} AS supply_pending,
      EXISTS (SELECT 1 FROM request_event ev WHERE ev.request_id=s.request_id AND ev.event_type='MISSION_COMPLETED'
        AND ev.payload->>'mission_id'=s.mission_id::text AND ev.payload->>'deferred_supply'='true') AS deferred_supply,
      (SELECT coalesce(jsonb_agg(v),'[]'::jsonb) FROM (SELECT id,state,size_bytes,detected_mime,checksum,created_at FROM evidence_metadata WHERE mission_stop_id=s.id AND state='READY' ORDER BY created_at DESC,id DESC LIMIT 5) v) AS evidence FROM mission_stop s
      LEFT JOIN assistance_request r ON r.id=s.request_id LEFT JOIN request_event e ON e.id=s.verification_revision
      WHERE s.mission_id=$1 ORDER BY s.sequence`,
      [id],
    );
    // Resolve the marker for this mission only. Never overwrite the team's dispatch position.
    const [teamPosition] = await this.db.query(
      `SELECT ST_Y(location::geometry) AS latitude,ST_X(location::geometry) AS longitude,captured_at
       FROM team_position WHERE team_id=$1`,
      [mission.team_id],
    );
    let mapPosition = teamPosition ?? null;
    for (const stop of stops) {
      // A failure or cancellation can happen before arrival. Neither proves the team got there.
      const confirmedAt = stop.status === 'COMPLETED' ? stop.completed_at ?? stop.arrived_at : stop.arrived_at;
      if (!confirmedAt || !Number.isFinite(stop.location?.latitude) || !Number.isFinite(stop.location?.longitude)) continue;
      if (!mapPosition || new Date(confirmedAt).getTime() > new Date(mapPosition.captured_at).getTime()) {
        mapPosition = { latitude: stop.location.latitude, longitude: stop.location.longitude, captured_at: confirmedAt };
      }
    }
    const [team] = await this.db.query(
      `SELECT t.name,${teamPhoneSql()} AS contact_phone,leader.user_id AS leader_id,leader.leader_phone
         FROM rescue_team t LEFT JOIN team_member leader
           ON leader.team_id=t.id AND leader.member_role='LEADER' AND leader.left_at IS NULL
        WHERE t.id=$1`,
      [mission.team_id],
    );
    const profiles = team?.leader_id ? await this.sessions.lookupUsers([team.leader_id]).catch(() => []) : [];
    return {
      mission_id: id,
      team: team ? {
        name: team.name, contact_phone: team.contact_phone,
        leader_name: profiles[0]?.display_name ?? null, leader_phone: staff || members[0]?.member_role === 'LEADER' ? team.leader_phone : null,
      } : null,
      is_routed: mission.is_routed,
      route_state: mission.route_state,
      route_error: mission.route_error,
      route_revision: mission.route_revision,
      status: mission.status,
      version: mission.version,
      can_manage: members[0]?.member_role === 'LEADER' && members[0]?.status === 'ACTIVE' || canAccessRequest(session, 'MISSION_RECORD_ON_BEHALF', mission),
      can_cancel: canAccessRequest(session, 'MISSION_ASSIGN', mission),
      can_closeout: canAccessRequest(session, 'REQUEST_RESOLVE', mission),
      on_behalf: members[0]?.member_role !== 'LEADER',
      team_id: mission.team_id,
      team_position: mapPosition,
      route: mission.route_plan,
      initial_route: initial?.plan ?? mission.route_plan,
      stops: stops.map((s: Record<string, unknown>) => {
        const facts = s.facts as Record<string, unknown> | null;
        const visit = (initial?.plan ?? mission.route_plan)?.stops?.find((p: RoutePoint) => p.id === s.request_id);
        return {
          id: s.id,
          request_id: s.request_id,
          work_cycle: s.work_cycle,
          request_status: s.request_status,
          request_work_cycle: s.request_work_cycle,
          sequence: s.sequence,
          kind: s.kind,
          location: s.location,
          status: s.status,
          priority: s.priority,
          followup_status: s.followup_status,
          supply_pending: s.supply_pending,
          deferred_supply: Boolean(s.deferred_supply || visit?.deferred_supply),
          needs_rescue: visit?.needs_rescue,
          delivery_only: Boolean(visit?.delivery_only),
          evidence: s.evidence,
          tracking_code: s.tracking_code,
          outcome_note: s.outcome_note,
          description: facts?.description ?? null,
          people_affected: facts?.people_affected ?? null,
          ...(staff || members[0]?.member_role === 'LEADER' ? { reporter_contact_phone: facts?.reporter_contact_phone ?? null } : {}),
        };
      }),
    };
  }

  async action(id: string, dto: RouteActionDto, key: string, request: Request) {
    const session = await this.sessions.require(request);
    const authorized = await this.route(id, request);
    let completedStopRequestId = null as string | null;
    const result = await this.idempotency.execute(this.db, {
      scopeKey: `response.route:${id}:${session.userId}`,
      command: 'response.route.action',
      key,
      requestHash: canonicalRequestHash(dto),
      execute: async (manager) => {
        const refs = await manager.query(
          'SELECT r.campaign_id FROM mission m JOIN assistance_request r ON r.id=m.request_id WHERE m.id=$1',
          [id],
        );
        if (!refs[0]) throw new AppError('NOT_FOUND', { status: 404 });
        let stops = (await manager.query('SELECT * FROM mission_stop WHERE mission_id=$1 ORDER BY sequence', [id])) as Stop[];
        const requestIds = stops
          .filter((s) => s.request_id)
          .map((s) => s.request_id)
          .sort();
        await manager.query('SELECT id FROM assistance_request WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [requestIds]);
        await manager.query('SELECT t.id FROM rescue_team t JOIN mission m ON m.team_id=t.id WHERE m.id=$1 FOR SHARE OF t', [id]);
        const members = await manager.query(
          `SELECT tm.member_role,t.status FROM team_member tm
          JOIN rescue_team t ON t.id=tm.team_id JOIN mission m ON m.team_id=t.id
          WHERE m.id=$1 AND tm.user_id=$2 AND tm.left_at IS NULL`,
          [id, session.userId],
        );
        const leader = members[0]?.member_role === 'LEADER' && members[0]?.status === 'ACTIVE';
        if (dto.action !== 'CANCEL' && !leader && (!canAccessRequest(session, 'MISSION_RECORD_ON_BEHALF', refs[0]) || !dto.recorded_basis || !dto.reported_by?.trim()))
          throw new AppError('FORBIDDEN', { status: 403 });
        const [mission] = await manager.query('SELECT * FROM mission WHERE id=$1 FOR UPDATE', [id]);
        if (!mission?.is_routed) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        stops = (await manager.query('SELECT * FROM mission_stop WHERE mission_id=$1 ORDER BY sequence FOR UPDATE', [id])) as Stop[];
        if (mission.version !== dto.expected_version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        if (finishedMission(mission.status)) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        let next = mission.status;
        let failedStopRequestId: string | null = null;
        if (dto.action === 'RETRY_ROUTE') {
          if (mission.route_state !== 'FAILED') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
          await this.replanner.enqueue(manager, id);
        } else if (dto.action === 'ACCEPT' || dto.action === 'DECLINE') {
          if (mission.status !== 'OFFERED') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
          if (dto.action === 'DECLINE' && !dto.note?.trim()) throw routingError('ROUTE_NOTE_REQUIRED', 'Vui lòng nhập lý do từ chối.', 400);
          next = dto.action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
        } else if (dto.action === 'CANCEL') {
          if (!canAccessRequest(session, 'MISSION_ASSIGN', refs[0])) throw new AppError('FORBIDDEN', { status: 403 });
          if (!dto.note?.trim()) throw routingError('ROUTE_NOTE_REQUIRED', 'Vui lòng nhập lý do dừng nhiệm vụ.', 400);
          if (mission.route_plan?.supply_plan || authorized.initial_route?.supply_plan || stops.some(stop => stop.kind === 'WAREHOUSE')) {
            // Keep the mission lock while checking the slip. Hand-over takes the matching pickup read lock.
            const supply = await missionSupplyState(id, this.sessions);
            if (supply.unsettled)
              throw routingError('UNSETTLED_ISSUED_GOODS', 'Đội đang giữ hàng chưa giao. Cần xử lý hàng trước khi dừng nhiệm vụ.');
            if (supply.open_request)
              throw routingError('ROUTE_PICKUP_REQUIRED', 'Vui lòng hủy phiếu lấy hàng đang chờ trước khi dừng nhiệm vụ.');
          }
          next = 'CANCELLED';
        } else {
          if (mission.status === 'OFFERED') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
          const pickup = mission.route_plan?.supply_plan ? await missionSupplyState(id, this.sessions) : null;
          const current = stops.find((s) => !['COMPLETED', 'FAILED', 'CANCELLED'].includes(s.status));
          if (!current || current.id !== dto.stop_id)
            throw routingError('ROUTE_STOP_ORDER', 'Vui lòng xử lý điểm hiện tại trước khi chuyển điểm.');
          if (current.request_id) {
            const [sos] = await manager.query('SELECT status,work_cycle,verification_revision FROM assistance_request WHERE id=$1', [
              current.request_id,
            ]);
            if (
              terminal.includes(sos.status) ||
              sos.work_cycle !== current.work_cycle ||
              sos.verification_revision !== current.verification_revision
            )
              throw routingError('ROUTE_STALE', 'Thông tin SOS đã thay đổi. Liên hệ điều phối viên để cập nhật nhiệm vụ.');
          }
          if (dto.action === 'START' && mission.route_state !== 'READY')
            throw routingError('ROUTE_NOT_READY', 'Chờ tuyến mới sẵn sàng trước khi di chuyển.');
          let target = '';
          if (dto.action === 'START' && current.status === 'PENDING') {
            target = 'EN_ROUTE';
            next = 'EN_ROUTE';
          }
          if (dto.action === 'ARRIVE' && current.status === 'EN_ROUTE') {
            target = 'ON_SCENE';
            next = 'ON_SCENE';
          }
          if (
            (dto.action === 'COMPLETE_STOP' && current.status === 'ON_SCENE') ||
            (dto.action === 'FAIL_STOP' && ['EN_ROUTE', 'ON_SCENE'].includes(current.status))
          ) {
            if (!(current.kind === 'WAREHOUSE' && dto.action === 'COMPLETE_STOP') && !dto.note?.trim())
              throw routingError('ROUTE_NOTE_REQUIRED', 'Vui lòng ghi kết quả tại điểm này.', 400);
            if (current.kind === 'WAREHOUSE' && dto.action === 'FAIL_STOP' &&
                (pickup?.unsettled || pickup?.open_request))
              throw routingError('ROUTE_PICKUP_REQUIRED', 'Cần hủy phiếu lấy hàng đang mở hoặc xử lý hàng đã nhận trước khi bỏ qua kho.');
            if (current.kind === 'WAREHOUSE' && dto.action === 'COMPLETE_STOP' && !pickup?.ready)
              throw routingError('ROUTE_PICKUP_REQUIRED', 'Kho cần bàn giao đủ các phiếu lấy hàng trước khi đội chuyển điểm.');
            if (
              current.kind === 'SOS' &&
              dto.action === 'COMPLETE_STOP' &&
              !stops.some((stop) => stop.kind === 'WAREHOUSE' && stop.status === 'FAILED') &&
              pickup?.targets.some((t) => t.request_id === current.request_id && !t.delivered)
            )
              throw routingError('ROUTE_DELIVERY_REQUIRED', 'Vui lòng xác nhận giao hàng tại SOS này trước khi hoàn thành điểm.');
            target = dto.action === 'COMPLETE_STOP' ? 'COMPLETED' : 'FAILED';
            if (target === 'FAILED') failedStopRequestId = current.request_id ?? mission.request_id;
            if (target === 'COMPLETED') completedStopRequestId = current.request_id ?? null;
            const remaining = stops.filter((s) => s.id !== current.id && !['COMPLETED', 'FAILED', 'CANCELLED'].includes(s.status));
            next = remaining.length
              ? 'ACCEPTED'
              : routedOutcome(stops.map((s) => ({ kind: s.kind, status: s.id === current.id ? target : s.status })));
            // The remaining route is recalculated after every handled SOS, so finished legs drop off the map.
            if ((current.kind === 'SOS' || current.kind === 'WAREHOUSE' && target === 'FAILED') && remaining.length) await this.replanner.enqueue(manager, id);
          }
          if (!target) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
          await manager.query(
            `UPDATE mission_stop SET status=$2,outcome_note=coalesce($3,outcome_note),version=version+1,
            completed_at=CASE WHEN $2 IN ('COMPLETED','FAILED') THEN now() ELSE NULL END WHERE id=$1`,
            [current.id, target, dto.note?.trim() || null],
          );
          const visit = mission.route_plan?.stops?.find((p: RoutePoint) => p.id === current.request_id);
          if (target === 'COMPLETED' && visit?.needs_rescue === false &&
              mission.route_plan?.supply_plan?.targets.some((t: { request_id: string }) => t.request_id === current.request_id) &&
              stops.some(stop => stop.kind === 'WAREHOUSE' && stop.status === 'FAILED'))
            throw routingError('ROUTE_DELIVERY_REQUIRED', 'Chưa nhận được hàng. Hãy báo không hoàn thành điểm để điều phối lại.');
          const deferred = target === 'COMPLETED' && (visit?.deferred_supply ||
            pickup?.targets.some(t => t.request_id === current.request_id && t.shortfall) ||
            (mission.route_plan?.supply_plan?.targets.some((t: { request_id: string }) => t.request_id === current.request_id) &&
              stops.some(stop => stop.kind === 'WAREHOUSE' && stop.status === 'FAILED')));
          if (current.request_id)
            await manager.query(
              `INSERT INTO request_event(request_id,actor_user_id,event_type,visibility,payload)
            VALUES($1,$2,$3,'REPORTER',$4::jsonb)`,
              [
                current.request_id,
                session.userId,
                'MISSION_' + target,
                JSON.stringify({ public_text_code: deferred ? 'MISSION_SUPPLY_PENDING' : 'MISSION_' + target, mission_id: id,
                  work_cycle: current.work_cycle, deferred_supply: Boolean(deferred) }),
              ],
            );
          await manager.query(
            `INSERT INTO mission_stop_event(mission_id,stop_id,actor_user_id,from_status,to_status,note,recorded_basis,reported_by)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              id,
              current.id,
              session.userId,
              current.status,
              target,
              dto.note?.trim() || null,
              leader ? null : dto.recorded_basis,
              leader ? null : dto.reported_by,
            ],
          );
        }
        if (['CANCELLED', 'DECLINED'].includes(next))
          await manager.query(
            `UPDATE mission_stop SET status='CANCELLED',version=version+1
          WHERE mission_id=$1 AND status NOT IN ('COMPLETED','FAILED','CANCELLED')`,
            [id],
          );
        const [updated] = returnedRows<{ id: string; status: string; version: number }>(
          await manager.query('UPDATE mission SET status=$2,version=version+1 WHERE id=$1 RETURNING id,status,version', [id, next]),
        );
        if (dto.action === 'ACCEPT') {
          const plan = mission.route_plan as Plan | null;
          if (plan?.stops.some(s => s.rescue_window?.preview_travel_ms != null)) {
            const anchored = acceptRescueStops(plan.stops, plan.legs, Date.now());
            await manager.query('UPDATE mission SET route_plan=$2::jsonb WHERE id=$1', [id, JSON.stringify({ ...plan, stops: anchored })]);
          }
          if (stops.length > 1 && mission.route_plan?.stops?.every((s: RoutePoint) => s.rescue_window))
            await this.replanner.enqueue(manager, id);
          const acceptRecipients = new Set<string>();
          const members = await manager.query(
            `SELECT user_id FROM team_member WHERE team_id=$1 AND left_at IS NULL`,
            [mission.team_id],
          ) as Array<{ user_id: string }>;
          for (const member of members) {
            if (member.user_id !== session.userId) acceptRecipients.add(member.user_id);
          }
          if (mission.coordinator_user_id && mission.coordinator_user_id !== session.userId) {
            acceptRecipients.add(mission.coordinator_user_id);
          }
          for (const recipient of acceptRecipients) {
            await manager.query(
              `INSERT INTO notice (recipient_user_id,source_id,source_version,notice_type,payload)
               VALUES ($1,$2,$3,'MISSION_ACCEPTED',jsonb_build_object('text_code','MISSION_ACCEPTED','mission_id',$2::uuid,'request_id',$4::uuid))
               ON CONFLICT DO NOTHING`,
              [recipient, id, Number(updated!.version), mission.request_id],
            );
          }
        }
        if (failedStopRequestId && mission.coordinator_user_id) {
          await manager.query(
            `INSERT INTO notice (recipient_user_id,source_id,source_version,notice_type,payload)
             VALUES ($1,$2,$3,'MISSION_FAILED',jsonb_build_object('text_code','MISSION_FAILED','mission_id',$2::uuid,'request_id',$4::uuid))
             ON CONFLICT DO NOTHING`,
            [mission.coordinator_user_id, id, Number(updated!.version), failedStopRequestId],
          );
        }
        if (dto.action === 'DECLINE') {
          await notifyMissionDeclined(manager, mission.coordinator_user_id, id, Number(updated!.version), mission.request_id);
        }
        await manager.query(
          `INSERT INTO mission_event(mission_id,actor_user_id,from_status,to_status,recorded_basis,reported_by,reason,outcome_note)
          VALUES($1,$2,$3,$4,$5,$6,$7,$7)`,
          [
            id,
            session.userId,
            mission.status,
            next,
            leader ? null : dto.recorded_basis,
            leader ? null : dto.reported_by,
            dto.note?.trim() || (leader ? null : 'Đội báo cập nhật tiến độ tại điểm nhiệm vụ.'),
          ],
        );
        if (finishedMission(next)) await manager.query("UPDATE mission SET route_state='READY',route_claim_token=NULL WHERE id=$1", [id]);
        for (const requestId of requestIds) await this.recompute(manager, requestId!, id, session.userId);
        return { status: 200, value: updated, resource: { type: 'mission', id } };
      },
      replay: async (_manager) => {
        const view = await this.route(id, request);
        return { id, status: view.status, version: view.version };
      },
    });
    // A completed SOS stop closes its request at once, without waiting for the rest of the route.
    if (completedStopRequestId && !result.replay) this.resolutions.scheduleAutomaticResolution(completedStopRequestId);
    return result;
  }

  private async recompute(manager: EntityManager, requestId: string, missionId: string, actorId: string) {
    const [row] = await manager.query('SELECT status,work_cycle FROM assistance_request WHERE id=$1', [requestId]);
    if (terminal.includes(row.status)) return;
    const missions = await manager.query(`SELECT status FROM mission_request_projection WHERE request_id=$1 AND work_cycle=$2`, [
      requestId,
      row.work_cycle,
    ]);
    const next = missions.some((m: { status: string }) => ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(m.status))
      ? 'IN_PROGRESS'
      : missions.some((m: { status: string }) => m.status === 'OFFERED')
        ? 'DISPATCHED'
        : 'TRIAGED';
    if (next !== row.status)
      await manager.query('UPDATE assistance_request SET status=$2,version=version+1 WHERE id=$1', [requestId, next]);
    await manager.query(
      `INSERT INTO request_event(request_id,actor_user_id,event_type,visibility,from_status,to_status,payload)
      VALUES($1,$2,'MISSION_ROUTE_PROGRESS','STAFF',$3,$4,$5::jsonb)`,
      [requestId, actorId, row.status, next, JSON.stringify({ mission_id: missionId })],
    );
  }
}
