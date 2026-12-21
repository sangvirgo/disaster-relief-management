import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { hasPermission, isSubCoordinatorGrant, ROLE_PERMISSIONS, type Grant } from '@c48/identity-contracts/permissions';
import { ReporterSessionService } from '../requests/reporter-session';
import { TeamPageQueryDto } from './teams.dto';
import { canPublishTeamContact, teamView, TeamRow, teamPhoneSql, teamLeaderIdSql, lookupDisplayNames } from './teams.helpers';
import { searchPattern } from '@c48/technical/pagination/search';
import { requestScopeFilter } from '../requests/request-scope';

const EXTERNAL_DISPATCH_RADIUS_M = 10_000;
const UNKNOWN_DISTANCE_SORT = 2_147_483_647;

const teamSelect = (extraColumns = '') => `SELECT ${extraColumns}t.id,t.name,t.team_kind,t.reporting_mode,t.external_contact_note,t.vehicle_plate,t.extra_plates,${teamPhoneSql()} AS contact_phone,
                           (SELECT tm.leader_phone FROM team_member tm WHERE tm.team_id=t.id AND tm.member_role='LEADER' AND tm.left_at IS NULL) AS leader_phone,
                           ${teamLeaderIdSql()} AS leader_id,
                           t.availability,t.status,t.version,t.created_at,
                           COALESCE(s.skills,ARRAY[]::text[]) AS skills,
                           CASE WHEN p.team_id IS NULL THEN NULL ELSE greatest(0,floor(extract(epoch FROM clock_timestamp()-p.captured_at)))::int END AS position_age_s,
                           p.accuracy_m AS position_accuracy_m,p.source AS position_source,
                           ST_X(p.location::geometry)::float8 AS longitude,ST_Y(p.location::geometry)::float8 AS latitude,
                           t.transfer_duty_id IS NOT NULL OR EXISTS (SELECT 1 FROM mission am WHERE am.team_id=t.id AND am.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')) AS busy
                      FROM rescue_team t
                      LEFT JOIN LATERAL (SELECT array_agg(ts.skill_code ORDER BY ts.skill_code) AS skills
                                           FROM team_skill ts WHERE ts.team_id=t.id) s ON true
                      LEFT JOIN team_position p ON p.team_id=t.id`;

function listFilters(route: string, userId: string, grants: unknown[], query: object): Record<string, unknown> {
  const queryFilters = { ...(query as Record<string, unknown>) };
  delete queryFilters.cursor;
  return { route, user_id: userId, grants, query: queryFilters };
}

function readScopeSql(grants: readonly Pick<Grant, 'role_code' | 'scope_type' | 'campaign_id'>[], userId: string, values: unknown[], alias = 't'): string {
  const branches: string[] = [];
  for (const grant of grants) {
    // A sub-coordinator reads the external (coordinator-reported) teams, so the panel can show them; nothing else.
    if (isSubCoordinatorGrant(grant)) branches.push(`${alias}.reporting_mode='COORDINATOR'`);
    const permissions: readonly string[] = ROLE_PERMISSIONS[grant.role_code];
    if (grant.scope_type === 'SYSTEM' && permissions.includes('TEAM_READ')) {
      branches.push('TRUE');
      continue;
    }
  }
  values.push(userId);
  branches.push(`EXISTS (SELECT 1 FROM team_member tm WHERE tm.team_id=${alias}.id AND tm.user_id=$${values.length} AND tm.left_at IS NULL)`);
  return `(${branches.join(' OR ')})`;
}

@Injectable()
export class TeamsQueriesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: ReporterSessionService,
  ) {}

  async skills(request: Request): Promise<Record<string, unknown>> {
    await this.sessions.require(request);
    const rows = await this.dataSource.query(
      'SELECT code,display_name FROM skill ORDER BY code',
    ) as Array<{ code: string; display_name: string }>;
    return { items: rows };
  }

  async list(query: TeamPageQueryDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const externalDispatch = query.reporting_mode === 'COORDINATOR' && Boolean(query.eligible_for_request_id);
    const filters = listFilters(externalDispatch ? 'response.teams.external-dispatch' : 'response.teams', session.userId, session.grants, query);
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const values: unknown[] = [];
    const conditions = [readScopeSql(session.grants, session.userId, values)];
    const add = (clause: (index: number) => string, value: unknown) => {
      values.push(value);
      conditions.push(clause(values.length));
    };
    const canReadAllTeams = hasPermission(session.grants, 'TEAM_READ', { campaignId: null });
    if (query.availability) add((index) => `t.availability=$${index}`, query.availability);
    if (query.status) add((index) => `t.status=$${index}`, query.status);
    if (query.reporting_mode) add((index) => `t.reporting_mode=$${index}`, query.reporting_mode);
    if (query.member_user_id) {
      add((index) => `EXISTS (SELECT 1 FROM team_member tm WHERE tm.team_id=t.id AND tm.user_id=$${index}::uuid AND tm.left_at IS NULL)`, query.member_user_id);
    }
    if (query.eligible_for_request_id && query.include_ineligible !== 'true') {
      add((index) => `NOT EXISTS (SELECT 1 FROM assistance_request ar
        JOIN incident_category_skill required ON required.category_code=ar.incident_category_code
        WHERE ar.id=$${index}::uuid AND NOT EXISTS (SELECT 1 FROM team_skill ts
          WHERE ts.team_id=t.id AND ts.skill_code=required.skill_code))`, query.eligible_for_request_id);
    }
    const pattern = searchPattern(query.q);
    if (pattern) {
      const memberIds = canReadAllTeams ? await this.matchingMemberIds(query.q) : [];
      if (memberIds.length) {
        values.push(pattern, memberIds);
        const patternIdx = values.length - 1;
        const idsIdx = values.length;
        conditions.push(
          `(t.name ILIKE $${patternIdx} ESCAPE '!' OR concat_ws(', ', t.vehicle_plate, array_to_string(t.extra_plates, ', ')) ILIKE $${patternIdx} ESCAPE '!' OR t.external_contact_note ILIKE $${patternIdx} ESCAPE '!' OR EXISTS (SELECT 1 FROM team_member tm WHERE tm.team_id=t.id AND tm.user_id=ANY($${idsIdx}::uuid[]) AND tm.left_at IS NULL))`,
        );
      } else {
        add((index) => `(t.name ILIKE $${index} ESCAPE '!' OR concat_ws(', ', t.vehicle_plate, array_to_string(t.extra_plates, ', ')) ILIKE $${index} ESCAPE '!' OR t.external_contact_note ILIKE $${index} ESCAPE '!')`, pattern);
      }
    }
    let select = teamSelect();
    let orderBy = 't.id,t.id';
    if (externalDispatch) {
      values.push(query.eligible_for_request_id);
      const requestParam = values.length;
      const scope = requestScopeFilter(session.grants, 'REQUEST_DETAIL_READ', values, 'ar');
      const ownMission = `EXISTS (SELECT 1 FROM mission_request_projection own
        WHERE own.team_id=t.id AND own.request_id=ar.id AND own.work_cycle=ar.work_cycle
          AND own.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE'))`;
      select = `${teamSelect('distance.distance_m,')}
        JOIN assistance_request ar ON ar.id=$${requestParam}::uuid AND ${scope}
        LEFT JOIN request_subject subject ON subject.request_id=ar.id
        CROSS JOIN LATERAL (SELECT ceil(ST_Distance(p.location,subject.location))::int AS distance_m) distance`;
      conditions.push(`(NOT EXISTS (SELECT 1 FROM mission busy WHERE busy.team_id=t.id
        AND busy.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')) OR ${ownMission})`);
      if (query.nearby_only === 'true') {
        conditions.push(`(distance.distance_m IS NULL OR distance.distance_m <= ${EXTERNAL_DISPATCH_RADIUS_M} OR ${ownMission})`);
      }
      const distanceSort = `coalesce(distance.distance_m,${UNKNOWN_DISTANCE_SORT})`;
      orderBy = `${distanceSort},t.id`;
    }
    values.push(cursor?.sort[0] ?? null, cursor?.id ?? null);
    const sortParam = `$${values.length - 1}::${externalDispatch ? 'int' : 'uuid'}`;
    const idParam = `$${values.length}::uuid`;
    conditions.push(`(${sortParam} IS NULL OR (${orderBy})>(${sortParam},${idParam}))`);
    const limit = query.limit ?? 50;
    values.push(limit + 1);
    const rows = await this.dataSource.query(
      `${select} WHERE ${conditions.join(' AND ')} ORDER BY ${orderBy} LIMIT $${values.length}`,
      values,
    ) as Array<TeamRow & { distance_m?: number | null }>;
    const more = rows.length > limit;
    const items = rows.slice(0, limit);
    const next = more ? items.at(-1) : undefined;
    const distances = !externalDispatch && query.eligible_for_request_id && items.length
      ? await this.dataSource.query(
        `SELECT p.team_id,round(ST_Distance(p.location,s.location)::numeric)::int AS distance_m
           FROM team_position p CROSS JOIN request_subject s
          WHERE p.team_id=ANY($1::uuid[]) AND s.request_id=$2`,
        [items.map((row) => row.id), query.eligible_for_request_id],
      ) as Array<{ team_id: string; distance_m: number }>
      : [];
    const distanceByTeam = new Map(distances.map((row) => [row.team_id, Number(row.distance_m)]));
    const skillRows = query.eligible_for_request_id && query.include_ineligible === 'true' && items.length
      ? await this.dataSource.query(
        `SELECT t.id,NOT EXISTS (SELECT 1 FROM assistance_request ar
          JOIN incident_category_skill required ON required.category_code=ar.incident_category_code
          WHERE ar.id=$2::uuid AND NOT EXISTS (SELECT 1 FROM team_skill ts
            WHERE ts.team_id=t.id AND ts.skill_code=required.skill_code)) AS skill_eligible
         FROM rescue_team t WHERE t.id=ANY($1::uuid[])`,
        [items.map((row) => row.id), query.eligible_for_request_id],
      ) as Array<{ id: string; skill_eligible: boolean }>
      : [];
    const showLeader = canReadAllTeams && !query.eligible_for_request_id;
    const names = await lookupDisplayNames(this.sessions, showLeader ? items.map(row => row.leader_id) : []);
    const skillByTeam = new Map(skillRows.map((row) => [row.id, row.skill_eligible]));
    return {
      // A sub-coordinator assigns external teams, so it needs their contact; coordinates stay with TEAM_READ.
      items: items.map((row) => ({ ...teamView(row, canReadAllTeams, canReadAllTeams || session.grants.some(isSubCoordinatorGrant),
        !query.eligible_for_request_id && (canReadAllTeams || canPublishTeamContact(row, session.grants)),
        !query.eligible_for_request_id && canPublishTeamContact(row, session.grants)),
        ...(showLeader && row.leader_id ? { leader_name: names.get(row.leader_id) ?? null } : {}),
        ...(row.distance_m != null ? { distance_m: row.distance_m }
          : distanceByTeam.has(row.id) ? { distance_m: distanceByTeam.get(row.id) } : {}),
        ...(skillByTeam.has(row.id) ? { skill_eligible: skillByTeam.get(row.id) } : {}) })),
      more,
      ...(next ? { cursor: encodeKeysetCursor([externalDispatch ? next.distance_m ?? UNKNOWN_DISTANCE_SORT : next.id], next.id, filters) } : {}),
    };
  }

  private async matchingMemberIds(rawQuery?: string): Promise<string[]> {
    const trimmed = rawQuery?.trim() ?? '';
    if (trimmed.length < 2 || trimmed.length > 64) return [];
    try {
      const result = await this.sessions.searchActiveUsers(trimmed, undefined, 100);
      return result.items.map(({ id }) => id);
    } catch {
      return [];
    }
  }

  async detail(teamId: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const row = await this.findTeam(this.dataSource, teamId);
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    const coordinatorRead = hasPermission(session.grants, 'TEAM_READ', { campaignId: null });
    let ownLeader = false;
    if (!coordinatorRead) {
      const members = await this.dataSource.query(
        'SELECT member_role FROM team_member WHERE team_id=$1 AND user_id=$2 AND left_at IS NULL LIMIT 1',
        [teamId, session.userId],
      ) as { member_role: string }[];
      if (!members.length) throw new AppError('FORBIDDEN', { status: 403 });
      ownLeader = members[0]?.member_role === 'LEADER';
    }
    const canManageContact = canPublishTeamContact(row, session.grants);
    const view = teamView(row, coordinatorRead || ownLeader, coordinatorRead, coordinatorRead || canManageContact, canManageContact);
    if (coordinatorRead && row.leader_id) {
      view.leader_name = (await lookupDisplayNames(this.sessions, [row.leader_id])).get(row.leader_id) ?? null;
    }
    return view;
  }

  async findTeam(queryable: Pick<DataSource | EntityManager, 'query'>, teamId: string, lock = false): Promise<TeamRow | undefined> {
    const rows = await queryable.query(
      `${teamSelect()} WHERE t.id=$1${lock ? ' FOR UPDATE OF t' : ''}`,
      [teamId],
    ) as TeamRow[];
    return rows[0];
  }
}
