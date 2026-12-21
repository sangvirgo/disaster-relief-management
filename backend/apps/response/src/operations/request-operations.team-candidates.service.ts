import { demoWorkloadOffset } from '../teams/demo-workload';
import { assertSingleP1, routePriorities } from '../missions/route-priority';
import { pendingSupplySql } from '../missions/pending-supply';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { ReporterSessionService, type ReporterSession } from '../requests/reporter-session';
import { lookupDisplayNames, teamView, TeamRow, teamPhoneSql } from '../teams/teams.helpers';
import { TeamCandidatesQueryDto } from './request-operations.dto';
import { RequestOperationsPersistenceService } from './request-operations.persistence.service';
import { dispatchReference, rankTeamCandidates, teamWorkload, TEAM_SHIFT_CAP_HOURS } from './request-operations.team-candidates.helpers';

interface TeamCandidateRow extends TeamRow {
  distance_m: number | null;
  leader_id: string | null;
  leader_phone: string | null;
  worked_hours_24h: number;
  recent_missions_24h: number;
  recent_missions_7d: number;
  recent_history: Array<Record<string, unknown>>;
  declined_for_request: boolean;
}

@Injectable()
export class RequestOperationsTeamCandidatesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: ReporterSessionService,
    private readonly persistence: RequestOperationsPersistenceService,
  ) {}

  async list(requestId: string, query: TeamCandidatesQueryDto, request: Request, includeLeaders = false): Promise<Record<string, unknown>> {
    return this.listForSession(requestId, query, await this.sessions.require(request), includeLeaders);
  }

  async listForSession(requestId: string, query: TeamCandidatesQueryDto, session: ReporterSession, includeLeaders = false): Promise<Record<string, unknown>> {
    const anchor = await this.persistence.staffRequest(this.dataSource, requestId, session, 'MISSION_ASSIGN');
    const group = await Promise.all((query.group_ids ?? []).map(id =>
      this.persistence.staffRequest(this.dataSource, id, session, 'MISSION_ASSIGN')));
    if (group.some(row => row.id === anchor.id || !anchor.campaign_id || row.campaign_id !== anchor.campaign_id ||
        row.incident_category_code !== anchor.incident_category_code))
      throw new AppError('ROUTE_GROUP_INVALID', { status: 409, userMessage: 'Các SOS phải cùng loại sự cố và cùng chiến dịch.' });
    let effectiveAnchor = anchor;
    if (query.delivery_priority && anchor.needs_relief_supplies) {
      const [state] = await this.dataSource.query(
        `SELECT ${pendingSupplySql} AS delivery_only FROM assistance_request r WHERE r.id=$1`, [anchor.id],
      ) as { delivery_only: boolean }[];
      if (state?.delivery_only) {
        effectiveAnchor = routePriorities([{ ...anchor, delivery_only: true, needs_rescue: false }], anchor.id, query.delivery_priority)[0]!;
      }
    }
    assertSingleP1([effectiveAnchor, ...group]);
    const source = dispatchReference(effectiveAnchor, group);
    const radiusM = Math.min(query.radius_m ?? 10_000, 10_000);
    // Operational distance tolerances for P1, P2 and P3/P4 respectively.
    const toleranceM = source.priority === 'P1' ? 0 : source.priority === 'P2' ? 500 : 2_000;
    const parameters = {
      radius_m: radiusM,
      shift_cap_hours: TEAM_SHIFT_CAP_HOURS,
      position_max_age_s: 1_800,
      priority: source.priority,
      reference_request_id: source.id,
      distance_tolerance_m: toleranceM,
    };
    const rows = await this.dataSource.query(
      `WITH target AS (
         SELECT r.id,r.incident_category_code,s.location AS request_location,
                statement_timestamp() AS query_time
           FROM assistance_request r JOIN request_subject s ON s.request_id=r.id
          WHERE r.id=$1
       ), declines AS (
         SELECT DISTINCT m.team_id
           FROM assistance_request r JOIN mission_request_projection m
             ON m.request_id=r.id AND m.work_cycle=r.work_cycle
          WHERE r.id=ANY($3::uuid[]) AND m.parent_status='DECLINED'
       ), eligible AS (
         SELECT t.id,t.name,t.team_kind,t.reporting_mode,t.external_contact_note,t.vehicle_plate,t.extra_plates,${teamPhoneSql()} AS contact_phone,t.availability,t.status,
                t.version,t.created_at,leader.user_id AS leader_id,leader.leader_phone,
                COALESCE((SELECT array_agg(ts.skill_code ORDER BY ts.skill_code) FROM team_skill ts WHERE ts.team_id=t.id),ARRAY[]::text[]) AS skills,
                floor(extract(epoch FROM (q.query_time-p.captured_at)))::int AS position_age_s,
                p.accuracy_m AS position_accuracy_m,p.source AS position_source,
                NULL::float8 AS longitude,NULL::float8 AS latitude,
                p.team_id AS position_team_id,p.captured_at,p.location AS position_location,q.request_location,q.query_time,
                CASE WHEN p.captured_at BETWEEN q.query_time-interval '30 minutes' AND q.query_time
                     THEN ST_Distance(q.request_location,p.location) END AS distance_m,
                recent.worked_hours_24h,recent.recent_missions_24h,recent.recent_missions_7d,recent.recent_history,
                declines.team_id IS NOT NULL AS declined_for_request
           FROM rescue_team t CROSS JOIN target q
           LEFT JOIN declines ON declines.team_id=t.id
           LEFT JOIN team_member leader ON leader.team_id=t.id AND leader.member_role='LEADER' AND leader.left_at IS NULL
           LEFT JOIN team_position p ON p.team_id=t.id
           LEFT JOIN LATERAL (
             WITH timed AS (
               SELECT m.*, clock_shift, m.created_at + clock_shift AS offered_at
                 FROM mission m
                 CROSS JOIN LATERAL (SELECT ${demoWorkloadOffset()} AS clock_shift) clock
                WHERE m.team_id=t.id
             )
             SELECT round(coalesce(sum(greatest(0, extract(epoch FROM (
                      least(coalesce(work.ended_at,q.query_time),q.query_time) -
                      greatest(work.accepted_at,q.query_time-interval '24 hours')
                    )))) FILTER (WHERE work.accepted_at IS NOT NULL),0) / 3600, 1)::float8 AS worked_hours_24h,
                    count(DISTINCT m.id) FILTER (WHERE m.status NOT IN ('DECLINED','CANCELLED') AND
                      (m.offered_at BETWEEN q.query_time-interval '24 hours' AND q.query_time OR EXISTS (
                        SELECT 1 FROM mission_event me WHERE me.mission_id=m.id AND me.recorded_at + m.clock_shift BETWEEN q.query_time-interval '24 hours' AND q.query_time
                      )))::int AS recent_missions_24h,
                    count(DISTINCT m.id) FILTER (WHERE m.status NOT IN ('DECLINED','CANCELLED') AND
                      (m.offered_at >= q.query_time-interval '7 days' OR EXISTS (
                        SELECT 1 FROM mission_event me WHERE me.mission_id=m.id AND me.recorded_at + m.clock_shift >= q.query_time-interval '7 days'
                      )))::int AS recent_missions_7d,
                    coalesce((
                      SELECT jsonb_agg(jsonb_build_object(
                        'id',history.id,'status',history.status,'mission_kind',history.mission_kind,
                        'created_at',history.created_at,'override_reason',history.override_reason,
                        'suggested_team_id',history.suggested_team_id,'last_progress',history.last_progress
                      ) ORDER BY history.created_at DESC,history.id DESC)
                      FROM (
                        SELECT m.id,m.status,m.mission_kind,m.offered_at AS created_at,m.override_reason,m.suggested_team_id,
                               (SELECT jsonb_build_object('status',me.to_status,'occurred_at',me.occurred_at + m.clock_shift,'recorded_basis',me.recorded_basis,'reported_by',me.reported_by)
                                  FROM mission_event me WHERE me.mission_id=m.id ORDER BY me.occurred_at DESC,me.id DESC LIMIT 1) AS last_progress
                          FROM timed m ORDER BY m.offered_at DESC,m.id DESC LIMIT 5
                      ) history
                    ),'[]'::jsonb) AS recent_history
               FROM timed m
               CROSS JOIN LATERAL (
                 SELECT min(me.occurred_at + m.clock_shift) FILTER (WHERE me.to_status='ACCEPTED') AS accepted_at,
                        min(me.occurred_at + m.clock_shift) FILTER (WHERE me.to_status IN
                          ('COMPLETED','PARTIALLY_COMPLETED','FAILED','CANCELLED','DECLINED')) AS ended_at
                   FROM mission_event me WHERE me.mission_id=m.id
               ) work
           ) recent ON true
          WHERE t.status='ACTIVE' AND t.availability='AVAILABLE'
            AND ((t.reporting_mode='APP' AND leader.user_id IS NOT NULL)
              OR (t.reporting_mode='COORDINATOR' AND NULLIF(btrim(t.external_contact_note),'') IS NOT NULL))
            AND t.transfer_duty_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM mission active
                             WHERE active.team_id=t.id AND active.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE'))
            AND NOT EXISTS (SELECT 1 FROM incident_category_skill required
                             WHERE required.category_code=q.incident_category_code
                               AND NOT EXISTS (SELECT 1 FROM team_skill ts
                                                WHERE ts.team_id=t.id AND ts.skill_code=required.skill_code))
       )
       SELECT id,name,team_kind,reporting_mode,external_contact_note,vehicle_plate,extra_plates,contact_phone,availability,status,version,created_at,
              skills,position_age_s,position_accuracy_m,position_source,longitude,latitude,distance_m,worked_hours_24h,recent_missions_24h,recent_missions_7d,recent_history,leader_id,leader_phone,
              declined_for_request
         FROM eligible
        WHERE position_team_id IS NULL
           OR captured_at < query_time-interval '30 minutes' OR captured_at > query_time
           OR (captured_at >= query_time-interval '30 minutes' AND captured_at <= query_time
               AND ST_DWithin(request_location,position_location,$2::float8))`,
      [source.id, radiusM, [anchor.id, ...group.map(row => row.id)]],
    ) as TeamCandidateRow[];

    const eligibleRows = rows.filter((row): row is TeamCandidateRow & { distance_m: number } => row.distance_m !== null);
    const preferApp = [effectiveAnchor, ...group].every(row => !row.needs_rescue && row.needs_relief_supplies) &&
      eligibleRows.some(row => row.reporting_mode === 'APP' && !row.declined_for_request) && await this.hasCampaignStock(source.id);
    const leaderNames = await lookupDisplayNames(this.sessions, includeLeaders ? eligibleRows.map(row => row.leader_id) : []);
    const items = rankTeamCandidates(eligibleRows
      .map((row) => ({ ...row, distance_m: Number(row.distance_m), recent_missions_24h: Number(row.recent_missions_24h), recent_missions_7d: Number(row.recent_missions_7d) })), toleranceM, preferApp)
      .map((row) => ({
        team: teamView(row, false, true, includeLeaders, false), distance_m: Number(row.distance_m.toFixed(1)), position_age_s: row.position_age_s,
        accuracy_m: row.position_accuracy_m === null ? null : Number(row.position_accuracy_m),
        recent_missions_24h: row.recent_missions_24h, has_active_work: false, in_band: row.in_band, suggested: row.suggested,
        worked_hours_24h: row.worked_hours_24h, needs_rest: row.needs_rest, declined_for_request: row.declined_for_request,
        ...(includeLeaders ? {
          leader_name: row.leader_id ? leaderNames.get(row.leader_id) ?? null : null,
          leader_phone: row.leader_phone,
        } : {}),
        recent_missions_7d: Number(row.recent_missions_7d), recent_history: row.recent_history ?? [],
      }));
    const unknownPosition = rows.filter((row) => row.distance_m === null).map((row) => ({
      ...teamWorkload(row.worked_hours_24h),
      team: teamView(row, false, true), distance_m: null, position_age_s: row.position_age_s,
      accuracy_m: row.position_accuracy_m === null ? null : Number(row.position_accuracy_m),
      recent_missions_24h: Number(row.recent_missions_24h), has_active_work: false, in_band: false, suggested: false,
      recent_missions_7d: Number(row.recent_missions_7d), recent_history: row.recent_history ?? [], declined_for_request: row.declined_for_request,
    }));
    return { parameters, items, unknown_position: unknownPosition };
  }

  private async hasCampaignStock(requestId: string): Promise<boolean> {
    try {
      const token = await this.sessions.serviceToken('logistics');
      const base = process.env.LOGISTICS_BASE_URL || 'http://logistics-api:3003';
      const response = await fetch(`${base}/api/v1/logistics/internal/mission-routing/requests/${requestId}/stock-available`, {
        headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2000),
      });
      return response.ok && ((await response.json()) as { available?: boolean }).available === true;
    } catch {
      return false;
    }
  }
}
