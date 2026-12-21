import { mapPostgresError } from '@c48/technical/persistence/postgres-errors';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { Request } from 'express';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { ReporterSessionService } from '../requests/reporter-session';
import { asObject, filtersHash, scopeSql, toIso } from '../operations/request-operations.helpers';
import { MISSION_VIEW_STATUSES, MissionMineQueryDto, MissionPageQueryDto } from './missions.dto';
import { MISSIONS_CONFIG, MissionsConfig } from './missions.config';
import { canAccessRequest } from '../requests/request-scope';
import { searchPattern } from '@c48/technical/pagination/search';
import { ENGAGEMENT_TTL_MINUTES } from '../requests/engagement-ttl';
import { statedSupplyCategoriesForRequest } from '@c48/technical/text/stated-supply-categories';
import { latestReporterOutcome, reporterOutcomeEvents } from '../requests/reporter-outcome';

interface MissionRow extends Record<string, unknown> {
  id: string;
  request_id: string;
  team_id: string;
  team_name: string;
  team_status: string;
  team_reporting_mode: 'APP' | 'COORDINATOR';
  external_contact_note?: string | null;
  work_cycle: number;
  status: string;
  mission_kind: string;
  version: number;
  created_at: Date | string;
  cursor_created_at: string;
  campaign_id: string | null;
  priority?: string | null;
  tracking_code?: string | null;
  approved_facts: unknown;
  current_approved_facts?: unknown;
  situation_approved_at?: Date | string | null;
  situation_changed?: boolean;
  member_role?: 'LEADER' | 'MEMBER';
  category_label?: string | null;
  fallback_category?: string | null;
  fallback_description?: string | null;
  fallback_people_affected?: number | string | null;
  fallback_location?: unknown;
  fallback_declared_danger?: boolean | null;
  fallback_reporter_contact_phone?: string | null;
  fallback_beneficiary_contact_phone?: string | null;
}

// Keep the request's original priority in its history. The mission badge follows
// the highest-priority outstanding visit, falling back to the original route after completion.
const missionPrioritySql = `COALESCE((SELECT st.priority FROM mission_stop st
  WHERE st.mission_id=m.id AND st.kind='SOS' AND st.priority IS NOT NULL
  ORDER BY (st.status IN ('COMPLETED','FAILED','CANCELLED')), st.priority, st.sequence LIMIT 1), r.priority)`;

function missionView(row: MissionRow, includeContacts: boolean, canManageMission: boolean): Record<string, unknown> {
  const facts = asObject(row.approved_facts);
  const people = facts.people_affected ?? row.fallback_people_affected;
  const view: Record<string, unknown> = {
    id: row.id,
    is_routed: row.is_routed === true,
    request_id: row.request_id,
    team: { id: row.team_id, name: row.team_name },
    status: row.status,
    mission_kind: row.mission_kind,
    priority: row.priority ?? null,
    tracking_code: row.tracking_code ?? null,
    version: Number(row.version),
    work_cycle: Number(row.work_cycle),
    created_at: toIso(row.created_at),
    category_label: row.category_label,
    category: facts.incident_category_code ?? row.fallback_category ?? null,
    description: facts.description ?? row.fallback_description ?? null,
    people_affected: people == null ? null : Number(people),
    location: facts.location ?? row.fallback_location ?? null,
    declared_danger: facts.reporter_declared_danger === true || (facts.reporter_declared_danger == null && row.fallback_declared_danger === true),
    can_manage_mission: canManageMission,
  };
  if (includeContacts) {
    view.reporter_contact_phone = facts.reporter_contact_phone ?? row.fallback_reporter_contact_phone ?? null;
    view.beneficiary_contact_phone = facts.beneficiary_contact_phone ?? row.fallback_beneficiary_contact_phone ?? null;
    view.alternate_contact = facts.alternate_contact ?? null;
  }
  if (row.current_approved_facts && row.situation_approved_at) {
    const current = asObject(row.current_approved_facts);
    // Explicit allowlist: never spread a verification payload (it also contains private contacts).
    view.current_situation = {
      description: current.description ?? null,
      people_affected: current.people_affected == null ? null : Number(current.people_affected),
      children_count: current.children_count == null ? null : Number(current.children_count),
      elderly_count: current.elderly_count == null ? null : Number(current.elderly_count),
      declared_danger: current.reporter_declared_danger === true,
      location: current.location ?? null,
      approved_at: toIso(row.situation_approved_at),
      changed_since_assignment: row.situation_changed === true,
    };
  }
  return view;
}

@Injectable()
export class MissionsQueriesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: ReporterSessionService,
    @Inject(MISSIONS_CONFIG) private readonly config: MissionsConfig,
  ) {}

  /**
   * Service-token-only projection. Logistics receives the single-mission destination for warehouse selection.
   */
  async internal(missionId: string, targetRequestId?: string, forPickup = false, includeDestination = false, forSupplySuggestion = false): Promise<Record<string, unknown>> {
    // A pickup cannot pass this check while a Response transition holds the mission write lock.
    // If pickup passes first, the cancelling command sees the slip as READY or issued in Logistics.
    const rows = await this.dataSource.query(
      `SELECT m.route_state,(SELECT kind FROM mission_stop st WHERE st.mission_id=m.id AND st.status NOT IN ('COMPLETED','FAILED','CANCELLED') ORDER BY sequence LIMIT 1) AS next_stop_kind,m.route_plan,m.is_routed,m.id,m.status,m.request_id,r.campaign_id,m.team_id,t.name AS team_name,t.reporting_mode AS team_reporting_mode,m.work_cycle,
              ST_Y(s.location::geometry) AS destination_latitude,ST_X(s.location::geometry) AS destination_longitude,
              CASE WHEN m.is_routed THEN ARRAY(
                SELECT st.request_id FROM mission_stop st JOIN assistance_request sos ON sos.id=st.request_id
                 WHERE st.mission_id=m.id AND (st.status='CANCELLED' OR sos.status IN ('RESOLVING','CANCELLED'))
              ) WHEN r.status IN ('RESOLVING','CANCELLED') THEN ARRAY[r.id] ELSE ARRAY[]::uuid[] END AS blocked_pickup_request_ids
         FROM mission m JOIN assistance_request r ON r.id=m.request_id JOIN rescue_team t ON t.id=m.team_id
         LEFT JOIN request_subject s ON s.request_id=r.id
        WHERE m.id=$1 ${forPickup ? 'FOR SHARE OF m NOWAIT' : ''}`,
      [missionId],
    ).catch((error: unknown) => { throw mapPostgresError(error) ?? error; }) as Array<{
      blocked_pickup_request_ids: string[]; id: string; status: string; request_id: string; campaign_id: string | null;
      team_id: string; team_name: string; work_cycle: number | string; is_routed: boolean;
      destination_latitude: number | null; destination_longitude: number | null;
    }>;
    let row = rows[0];
    if (targetRequestId && row && (row.is_routed || targetRequestId !== row.request_id)) {
      const [target] = await this.dataSource.query('SELECT request_id,work_cycle,status AS stop_status FROM mission_stop WHERE mission_id=$1 AND request_id=$2', [missionId,targetRequestId]);
      if (!target) throw new AppError('NOT_FOUND', { status: 404 });
      row = { ...row, request_id: target.request_id, work_cycle: target.work_cycle, ...{ stop_status: target.stop_status } };
    }
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    const members = await this.dataSource.query(
      'SELECT user_id,member_role FROM team_member WHERE team_id=$1 AND left_at IS NULL ORDER BY user_id',
      [row.team_id],
    ) as Array<{ user_id: string; member_role: string }>;
    // Engagements live only in Response; Logistics needs them to recognise a sub-coordinator.
    const engaged = row.campaign_id ? await this.dataSource.query(
      `SELECT DISTINCT ce.user_id FROM campaign_engagement ce JOIN campaign c ON c.id=ce.campaign_id
        WHERE ce.campaign_id=$1 AND c.status='ACTIVE' AND ce.ended_at IS NULL
          AND ce.last_active_at > now()-interval '${ENGAGEMENT_TTL_MINUTES} minutes'`, [row.campaign_id],
    ) as Array<{ user_id: string }> : [];
    const [supplyFacts] = forSupplySuggestion ? await this.dataSource.query(
      `SELECT r.relief_items_text,e.payload->'approved_facts'->>'description' AS description
         FROM assistance_request r LEFT JOIN request_event e ON e.id=r.verification_revision AND e.request_id=r.id
        WHERE r.id=$1 AND r.work_cycle=$2 AND r.needs_relief_supplies`,
      [row.request_id, row.work_cycle],
    ) as Array<{ relief_items_text: string | null; description: string | null }> : [];
    return {
      id: row.id,
      ...(engaged.length ? { engaged_user_ids: engaged.map((entry) => entry.user_id) } : {}),
      ...(forPickup ? { blocked_pickup_request_ids: row.blocked_pickup_request_ids } : {}),
      ...(supplyFacts ? { supply_categories: statedSupplyCategoriesForRequest(supplyFacts.relief_items_text, supplyFacts.description) } : {}),
      ...(includeDestination && !row.is_routed ? {
        destination: row.destination_latitude == null || row.destination_longitude == null ? null :
          { latitude: row.destination_latitude, longitude: row.destination_longitude },
      } : {}),
      // External teams bring their own supplies; Logistics refuses supply requests for them.
      ...((row as unknown as { team_reporting_mode?: string }).team_reporting_mode === 'COORDINATOR' ? { external_team: true } : {}),
      ...(row.is_routed ? { is_routed: true,
      route_state:(row as unknown as {route_state?:string}).route_state,
      next_stop_kind:(row as unknown as {next_stop_kind?:string}).next_stop_kind,
      stop_status: (row as unknown as { stop_status?: string }).stop_status,
      supply_targets: ((row as unknown as { route_plan?: { supply_plan?: { targets?: unknown[] } } }).route_plan?.supply_plan?.targets || []).map((t: unknown) => { const v = t as { request_id: string; work_cycle: number }; return { request_id: v.request_id, work_cycle: v.work_cycle }; }),
      route_warehouse_id: (row as unknown as { route_plan?: { supply_plan?: { warehouse?: { id: string } } } }).route_plan?.supply_plan?.warehouse?.id,
      } : {}),
      status: row.status,
      request_id: row.request_id,
      campaign_id: row.campaign_id ?? null,
      team_id: row.team_id,
      team_name: row.team_name,
      work_cycle: Number(row.work_cycle),
      member_user_ids: members.map((member) => member.user_id),
      leader_user_ids: members.filter((member) => member.member_role === 'LEADER').map((member) => member.user_id),
    };
  }

  async mine(query: MissionMineQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const teams = await this.dataSource.query(
      `SELECT team_id,member_role FROM team_member WHERE user_id=$1 AND left_at IS NULL ORDER BY team_id`, [session.userId],
    ) as Array<{ team_id: string; member_role: 'LEADER' | 'MEMBER' }>;
    if (!teams.length) throw new AppError('FORBIDDEN', { status: 403 });
    const teamIds = teams.map(({ team_id }) => team_id);
    const leaderTeams = new Set(teams.filter(({ member_role }) => member_role === 'LEADER').map(({ team_id }) => team_id));
    const filters = filtersHash(session.grants, session.userId, query, 'missions/mine');
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const limit = query.limit ?? 50;
    // Sort before pagination so newly offered work stays on the first page.
    const rows = await this.dataSource.query(
      `SELECT m.is_routed,m.id,m.request_id,m.team_id,t.name AS team_name,t.status AS team_status,t.reporting_mode AS team_reporting_mode,m.work_cycle,m.status,m.mission_kind,m.version,m.created_at,
              to_char(m.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
              r.campaign_id,${missionPrioritySql} AS priority,COALESCE(r.dispatch_code,r.tracking_code) AS tracking_code,e.payload->'approved_facts' AS approved_facts,
              current_event.payload->'approved_facts' AS current_approved_facts,
              current_event.occurred_at AS situation_approved_at,
              current_event.id<>m.verification_revision AS situation_changed,
              COALESCE(CASE WHEN r.incident_category_code='OTHER' THEN r.reported_incident END,
                (SELECT display_name FROM incident_category WHERE code=r.incident_category_code)) AS category_label,
              r.incident_category_code AS fallback_category,r.description AS fallback_description,
              s.people_affected AS fallback_people_affected,
              CASE WHEN s.location IS NOT NULL THEN ST_AsGeoJSON(s.location)::jsonb ELSE NULL END AS fallback_location,
              r.reporter_declared_danger AS fallback_declared_danger,
              r.reporter_contact_phone AS fallback_reporter_contact_phone,
              s.beneficiary_contact_phone AS fallback_beneficiary_contact_phone,
              tm.member_role
         FROM mission m JOIN rescue_team t ON t.id=m.team_id
         JOIN assistance_request r ON r.id=m.request_id
         LEFT JOIN request_subject s ON s.request_id=r.id
         JOIN request_event e ON e.id=m.verification_revision AND e.request_id=m.request_id
         LEFT JOIN request_event current_event ON current_event.id=r.verification_revision
           AND current_event.request_id=m.request_id AND r.work_cycle=m.work_cycle
         JOIN team_member tm ON tm.team_id=m.team_id AND tm.user_id=$1 AND tm.left_at IS NULL
        WHERE m.team_id=ANY($2::uuid[])
          AND ($3::timestamptz IS NULL OR (m.created_at,m.id)<($3::timestamptz,$4::uuid))
          AND ($6::text[] IS NULL OR m.status=ANY($6::text[]))
          AND ($7::text IS NULL OR COALESCE(r.dispatch_code,r.tracking_code) ILIKE $7 ESCAPE '!' OR t.name ILIKE $7 ESCAPE '!' OR m.id::text ILIKE $7 ESCAPE '!')
          AND ($8::timestamptz IS NULL OR m.created_at >= $8::timestamptz)
          AND ($9::timestamptz IS NULL OR m.created_at < $9::timestamptz)
        ORDER BY m.created_at DESC,m.id DESC LIMIT $5`,
      [session.userId, teamIds, cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1,
        query.status ? [query.status] : query.view && query.view !== 'all' ? [...MISSION_VIEW_STATUSES[query.view]] : null,
        searchPattern(query.q), query.from ?? null, query.to ?? null],
    ) as MissionRow[];
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    return {
      items: page.map((row) => {
        const isLeader = leaderTeams.has(row.team_id);
        return missionView(row, isLeader, isLeader && row.team_status === 'ACTIVE');
      }),
      more,
      ...(next ? { cursor: encodeKeysetCursor([next.cursor_created_at], next.id, filters) } : {}),
    };
  }

  async detail(missionId: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const row = await this.findMission(this.dataSource, missionId);
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    const memberRows = await this.dataSource.query(
      `SELECT member_role FROM team_member WHERE team_id=$1 AND user_id=$2 AND left_at IS NULL LIMIT 1`,
      [row.team_id, session.userId],
    ) as Array<{ member_role: 'LEADER' | 'MEMBER' }>;
    const isMember = memberRows.length > 0;
    const staffAllowed = canAccessRequest(session, 'REQUEST_DETAIL_READ', row);
    if (!isMember && !staffAllowed) throw new AppError('FORBIDDEN', { status: 403 });
    const isLeader = memberRows[0]?.member_role === 'LEADER';
    const includeContacts = staffAllowed || isLeader;
    const canReadRequestEvidence = staffAllowed || (isLeader && session.grants.some(grant => grant.role_code === 'VOLUNTEER'));
    const [events, evidence, requestEvidence, reporterOutcome] = await Promise.all([
      this.dataSource.query(
        `SELECT id,actor_user_id,from_status,to_status,recorded_basis,reported_by,reason,outcome_note,occurred_at,recorded_at
           FROM mission_event WHERE mission_id=$1 ORDER BY occurred_at,id`, [missionId],
      ) as Promise<Array<Record<string, unknown>>>,
      this.dataSource.query(
        `SELECT id,state,size_bytes,detected_mime,checksum,created_at
           FROM evidence_metadata WHERE mission_id=$1 AND state='READY' ORDER BY created_at,id`, [missionId],
      ) as Promise<Array<Record<string, unknown>>>,
      canReadRequestEvidence ? this.dataSource.query(
        `SELECT id,state,size_bytes,detected_mime,checksum,created_at
           FROM evidence_metadata WHERE request_id=$1 AND state='READY' ORDER BY created_at,id`, [row.request_id],
      ) as Promise<Array<Record<string, unknown>>> : Promise.resolve([]),
      // The reporter's own answer about the SOS (safe or sent by mistake) helps the team decide how to act.
      latestReporterOutcome(this.dataSource, row.request_id, Number(row.work_cycle)),
    ]);
    return {
      ...missionView(row, includeContacts, isLeader && row.team_status === 'ACTIVE'),
      can_record_on_behalf: canAccessRequest(session, 'MISSION_RECORD_ON_BEHALF', row),
      team: {
        id: row.team_id, name: row.team_name, reporting_mode: row.team_reporting_mode,
        ...(staffAllowed && row.team_reporting_mode === 'COORDINATOR'
          ? { external_contact_note: row.external_contact_note ?? null } : {}),
      },
      timeline: { items: events.map((event) => ({
        id: event.id, actor_user_id: event.actor_user_id, from_status: event.from_status, to_status: event.to_status,
        recorded_basis: event.recorded_basis, reported_by: event.reported_by, reason: event.reason,
        outcome_note: event.outcome_note, occurred_at: toIso(event.occurred_at as Date | string),
        recorded_at: toIso(event.recorded_at as Date | string), recorded_on_behalf: event.recorded_basis !== null,
      })) },
      ...(reporterOutcome && Object.values(reporterOutcomeEvents).includes(reporterOutcome.event_type)
        ? { reporter_outcome: { event_type: reporterOutcome.event_type, occurred_at: toIso(reporterOutcome.occurred_at) } } : {}),
      ...(canReadRequestEvidence ? { request_evidence: { items: requestEvidence.map(item => ({
        id: item.id, state: item.state, size_bytes: Number(item.size_bytes), detected_mime: item.detected_mime,
        checksum: item.checksum, created_at: toIso(item.created_at as Date | string),
      })) } } : {}),
      evidence: { items: evidence.map((item) => ({
        id: item.id, state: item.state, size_bytes: Number(item.size_bytes), detected_mime: item.detected_mime,
        checksum: item.checksum, created_at: toIso(item.created_at as Date | string),
      })) },
    };
  }

  async overdueOffers(query: MissionPageQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const filters = filtersHash(session.grants, session.userId, query, 'missions/overdue-offers');
    const values: unknown[] = [this.config.offerOverdueMinutes];
    const scope = scopeSql(session.grants, 'MISSION_OVERDUE_READ', values, 'r');
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const cursorTime = values.push(cursor?.sort[0] ?? null);
    const cursorId = values.push(cursor?.id ?? null);
    const limitIndex = values.push((query.limit ?? 50) + 1);
    const rows = await this.dataSource.query(
      `SELECT m.is_routed,m.id,m.request_id,m.team_id,t.name AS team_name,m.status,m.mission_kind,m.version,m.created_at,
              to_char(m.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
              r.campaign_id
         FROM mission m JOIN assistance_request r ON r.id=m.request_id JOIN rescue_team t ON t.id=m.team_id
        WHERE m.status='OFFERED' AND m.created_at<=statement_timestamp()-($1::int*interval '1 minute')
          AND ${scope}
          AND ($${cursorTime}::timestamptz IS NULL OR (m.created_at,m.id)>($${cursorTime}::timestamptz,$${cursorId}::uuid))
        ORDER BY m.created_at,m.id LIMIT $${limitIndex}`,
      values,
    ) as Array<MissionRow & { campaign_id: string | null }>;
    const limit = query.limit ?? 50;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    return {
      items: page.map((row) => ({
        id: row.id, request_id: row.request_id, team: { id: row.team_id, name: row.team_name },
        status: row.status, version: Number(row.version), created_at: toIso(row.created_at),
      })),
      more,
      ...(next ? { cursor: encodeKeysetCursor([next.cursor_created_at], next.id, filters) } : {}),
    };
  }

  async findMission(queryable: Pick<DataSource, 'query'>, missionId: string): Promise<MissionRow | undefined> {
    const rows = await queryable.query(
      `SELECT m.is_routed,m.id,m.request_id,m.team_id,t.name AS team_name,t.status AS team_status,t.reporting_mode AS team_reporting_mode,t.external_contact_note,m.work_cycle,m.status,m.mission_kind,m.version,m.created_at,
              to_char(m.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
              r.campaign_id,${missionPrioritySql} AS priority,COALESCE(r.dispatch_code,r.tracking_code) AS tracking_code,e.payload->'approved_facts' AS approved_facts,
              current_event.payload->'approved_facts' AS current_approved_facts,
              current_event.occurred_at AS situation_approved_at,
              current_event.id<>m.verification_revision AS situation_changed,
              COALESCE(CASE WHEN r.incident_category_code='OTHER' THEN r.reported_incident END,
                (SELECT display_name FROM incident_category WHERE code=r.incident_category_code)) AS category_label,
              r.incident_category_code AS fallback_category,r.description AS fallback_description,
              s.people_affected AS fallback_people_affected,
              CASE WHEN s.location IS NOT NULL THEN ST_AsGeoJSON(s.location)::jsonb ELSE NULL END AS fallback_location,
              r.reporter_declared_danger AS fallback_declared_danger,
              r.reporter_contact_phone AS fallback_reporter_contact_phone,
              s.beneficiary_contact_phone AS fallback_beneficiary_contact_phone
         FROM mission m JOIN rescue_team t ON t.id=m.team_id
         JOIN assistance_request r ON r.id=m.request_id
         LEFT JOIN request_subject s ON s.request_id=r.id
         JOIN request_event e ON e.id=m.verification_revision AND e.request_id=m.request_id
         LEFT JOIN request_event current_event ON current_event.id=r.verification_revision
           AND current_event.request_id=m.request_id AND r.work_cycle=m.work_cycle
        WHERE m.id=$1`, [missionId],
    ) as MissionRow[];
    return rows[0];
  }
}
