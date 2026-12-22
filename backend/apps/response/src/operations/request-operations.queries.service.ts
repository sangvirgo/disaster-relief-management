import { splitLinks } from './request-need-split';
import { loadMissionsConfig } from '../missions/missions.config';
import { pendingSupplySql } from '../missions/pending-supply';
import { duplicateSimilaritySql } from './duplicate-similarity';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { requestSearchTerms } from '../requests/request-search';
import { AppError } from '@c48/technical/errors/errors';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { isRelief, reliefInput, reliefRules, type ReliefFacts } from '../ai/relief-priority';
import { aiPriorityAdvisory, currentAiAdvisory } from '../ai/ai-priority-advisory';
import { assessFastTrack, hasPossibleDuplicate, ruleAdvisory as priorityAdvisory } from './request-operations.fast-track';
import { hasPendingSupplement, visibleEvidenceRequestIdsSql } from './request-operations.verification.helpers';
import { ReporterSessionService } from '../requests/reporter-session';
import { latestReporterOutcome } from '../requests/reporter-outcome';
import { descriptionSupplyHint } from './description-supply-hint';
import { statedSupplyCategoriesForRequest } from '@c48/technical/text/stated-supply-categories';
import type { ReporterSession } from '../requests/reporter-session';
import type { RequestOperationPageDto, RequestQueueQueryDto, RequestQueueSearchDto } from './request-operations.dto';
import { REQUEST_OPERATIONS_CONFIG } from './request-operations.config';
import { asObject, filtersHash, isTerminalRequestStatus, openDangerStatuses, parseBbox, relatedRequestIds, restrictEventPayload, scopeSql, toIso } from './request-operations.helpers';
import type { OperationRequestRow, QueueRow, RequestEventRow, RequestOperationsConfig } from './request-operations.types';
import { decisionView, eventView } from './request-operations.mapper';
import { RequestOperationsPersistenceService } from './request-operations.persistence.service';
import { canAccessRequest } from '../requests/request-scope';
import { teamPhoneSql, teamLeaderIdSql, lookupDisplayNames } from '../teams/teams.helpers';

type ScoredQueueRow = QueueRow & {
  reported_incident?: string | null;
  supply_pending?: boolean;
  reporter_outcome_json?: { event_type: 'REPORTER_SAFE' | 'REPORTER_SENT_BY_MISTAKE'; occurred_at: Date | string } | null;
  handled_by: string | null;
  handled_at: Date | string | null;
  description: string | null;
  relief_items_text?: string | null;
  children_count: number | null;
  elderly_count: number | null;
  needs_rescue: boolean;
  needs_relief_supplies: boolean;
  work_cycle: number;
  ai_input_hash: string | null;
  ai_request_version: number | null;
  ai_model: string | null;
  ai_status: string | null;
  ai_extracted_json: unknown;
  ai_review_status: string | null;
};

function countOrNull(value: unknown): number | null {
  return value == null ? null : Number(value);
}

@Injectable()
export class RequestOperationsQueriesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: ReporterSessionService,
    @Inject(REQUEST_OPERATIONS_CONFIG) private readonly config: RequestOperationsConfig,
    private readonly persistence: RequestOperationsPersistenceService,
  ) {}

  private readonly offerMinutes = loadMissionsConfig().offerOverdueMinutes;

  async queue(query: RequestQueueQueryDto | RequestQueueSearchDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const limit = query.limit ?? 50;
    const filters = filtersHash(session.grants, session.userId, query, 'requests');
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const values: unknown[] = [];
    const scope = scopeSql(session.grants, 'REQUEST_QUEUE_READ', values, 'r');
    const conditions = [scope];
    const add = (clause: (index: number) => string, value: unknown) => { values.push(value); conditions.push(clause(values.length)); };
    if (query.review_lane === 'ALL') {
      // Explicit all-lanes request, for example "Tất cả trạng thái" in the coordinator queue.
    } else if (query.review_lane) {
      add((index) => `r.review_lane=$${index}`, query.review_lane);
    } else if (!query.attention && query.overdue !== 'true') {
      add((index) => `r.review_lane=$${index}`, 'NORMAL');
    }
    switch (query.attention) {
      case 'DANGER_WAITING':
        conditions.push("r.reporter_declared_danger AND r.status IN ('SUBMITTED','VERIFYING')");
        break;
      case 'VERIFY_OVERDUE':
        conditions.push("r.status IN ('SUBMITTED','VERIFYING')");
        add(index => `r.received_at <= now() - ($${index}::int * interval '1 minute')`, this.config.overdueMinutes);
        break;
      case 'AWAITING_TEAM':
        conditions.push(`r.status IN ('VERIFIED','TRIAGED') AND NOT EXISTS (
          SELECT 1 FROM mission m WHERE m.request_id = r.id AND m.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE'))`);
        break;
      case 'OFFER_OVERDUE':
        add(index => `EXISTS (SELECT 1 FROM mission m WHERE m.request_id = r.id AND m.status = 'OFFERED'
          AND m.created_at <= now() - ($${index}::int * interval '1 minute'))`, this.offerMinutes);
        break;
    }
    if (query.status) add((index) => `r.status=$${index}`, query.status);
    if (query.open_only === 'true') conditions.push("r.status NOT IN ('RESOLVED','CLOSED','CANCELLED','REJECTED','DUPLICATE')");
    if (query.campaign_id) add((index) => `r.campaign_id=$${index}::uuid`, query.campaign_id);
    if (query.priority) add((index) => `r.priority=$${index}`, query.priority);
    if (query.category) add((index) => `r.incident_category_code=$${index}`, query.category);
    if (query.from) add((index) => `r.received_at >= $${index}::timestamptz`, query.from);
    if (query.to) add((index) => `r.received_at <= $${index}::timestamptz`, query.to);
    if (query.declared_danger) add((index) => `r.reporter_declared_danger=$${index}`, query.declared_danger === 'true');
    const searchQuery = 'q' in query ? query.q : undefined;
    if (searchQuery?.trim()) {
      const search = requestSearchTerms(searchQuery);
      values.push(search.trackingCodePattern, search.reporterPhone);
      conditions.push(`(COALESCE(r.dispatch_code,r.tracking_code) ILIKE $${values.length - 1} ESCAPE '!' OR r.reporter_contact_phone=$${values.length})`);
    }
    if (query.unassigned === 'true') conditions.push("r.campaign_id IS NULL AND r.campaign_match_state IN ('UNMATCHED','CONFLICT')");
    if (query.campaign_match_state) add((index) => `r.campaign_match_state=$${index}`, query.campaign_match_state);
    if (query.need === 'RESCUE') conditions.push('COALESCE(r.needs_rescue,false) AND NOT r.needs_relief_supplies');
    const pending = `(r.status IN ('TRIAGED','DISPATCHED','IN_PROGRESS') AND r.needs_relief_supplies AND ${pendingSupplySql})`;
    if (query.need === 'RELIEF') conditions.push(`((NOT COALESCE(r.needs_rescue,false) AND r.needs_relief_supplies) OR ${pending})`);
    if (query.need === 'BOTH') conditions.push(`COALESCE(r.needs_rescue,false) AND r.needs_relief_supplies AND NOT ${pending}`);
    const bbox = parseBbox(query.bbox);
    if (bbox) {
      values.push(...bbox);
      conditions.push(`ST_Intersects(s.location,ST_MakeEnvelope($${values.length - 3},$${values.length - 2},$${values.length - 1},$${values.length},4326)::geography)`);
    }
    const overdue = `((r.status='SUBMITTED' AND r.received_at < clock_timestamp()-($${values.length + 1} * interval '1 minute')) OR (r.status='VERIFYING' AND r.verifying_since < clock_timestamp()-($${values.length + 1} * interval '1 minute')) OR (r.reporter_declared_danger AND r.status IN (${openDangerStatuses})))`;
    values.push(this.config.overdueMinutes);
    if (query.overdue === 'true') conditions.push(overdue);
    if (query.overdue === 'false') conditions.push(`NOT ${overdue}`);
    values.push(cursor?.sort[0] ?? null, cursor?.id ?? null);
    conditions.push(`($${values.length - 1}::timestamptz IS NULL OR (r.received_at,r.id)<($${values.length - 1}::timestamptz,$${values.length}::uuid))`);
    values.push(limit + 1);
    const rows = await this.dataSource.query(
      `SELECT r.id,COALESCE(r.dispatch_code,r.tracking_code) AS tracking_code,r.status,r.priority,r.campaign_id,r.campaign_match_state,r.campaign_candidate_ids,
              r.handled_by,r.handled_at,r.review_lane,r.report_mode,r.incident_category_code AS category,r.reported_incident,
              (SELECT jsonb_build_object('event_type',e.event_type,'occurred_at',e.occurred_at) FROM request_event e
                WHERE e.request_id=r.id AND e.payload->>'work_cycle'=r.work_cycle::text
                  AND e.event_type IN ('REPORTER_SAFE','REPORTER_SENT_BY_MISTAKE')
                ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1) AS reporter_outcome_json,
              r.description,r.relief_items_text,r.needs_rescue,r.needs_relief_supplies,r.work_cycle,${pending} AS supply_pending,
              s.people_affected,s.children_count,s.elderly_count,r.received_at,
              to_char(r.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_received_at,
              r.reporter_declared_danger AS declared_danger,${overdue} AS overdue,
              CASE WHEN r.reporter_contact_phone IS NULL THEN NULL ELSE '******'||right(r.reporter_contact_phone,4) END AS reporter_contact_phone,
              round(ST_X(s.location::geometry)::numeric,3)::float8 AS longitude,
              round(ST_Y(s.location::geometry)::numeric,3)::float8 AS latitude,
              ai.model AS ai_model,ai.status AS ai_status,ai.extracted_json AS ai_extracted_json,
              ai.review_status AS ai_review_status,ai.input_hash AS ai_input_hash,ai.request_version AS ai_request_version,
              coalesce((SELECT e.payload->'flags' FROM request_event e WHERE e.request_id=r.id AND e.event_type='PROXY_ACTIVITY_FLAG' ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1),'[]'::jsonb) AS proxy_activity_flags
         FROM assistance_request r JOIN request_subject s ON s.request_id=r.id
         LEFT JOIN LATERAL (
           SELECT model,status,extracted_json,review_status,input_hash,request_version FROM ai_advisory
            WHERE request_id=r.id ORDER BY created_at DESC,id DESC LIMIT 1
         ) ai ON true
        WHERE ${conditions.join(' AND ')}
        ORDER BY r.received_at DESC,r.id DESC LIMIT $${values.length}`,
      values,
    ) as ScoredQueueRow[];
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const holderNames = await lookupDisplayNames(this.sessions, page.map((row) => row.handled_by));
    const items = page.map((row) => {
      const facts = {
        incidentCategoryCode: row.category,
        description: row.description,
        reliefItemsText: row.relief_items_text,
        reporterDeclaredDanger: row.declared_danger,
        peopleAffected: countOrNull(row.people_affected),
        childrenCount: countOrNull(row.children_count),
        elderlyCount: countOrNull(row.elderly_count),
        needsRescue: row.needs_rescue,
        needsReliefSupplies: row.needs_relief_supplies,
      };
      const ruleView = priorityAdvisory(facts);
      const aiView = aiPriorityAdvisory(currentAiAdvisory(row.ai_status ? {
        model: row.ai_model, input_hash: row.ai_input_hash, request_version: row.ai_request_version,
        status: row.ai_status,
        extracted_json: row.ai_extracted_json,
        review_status: row.ai_review_status,
      } : undefined, facts, Number(row.work_cycle)));
      return {
        id: row.id, tracking_code: row.tracking_code, status: row.status, priority: row.priority,
        campaign_id: row.campaign_id, campaign_match_state: row.campaign_match_state,
        campaign_candidate_ids: row.campaign_candidate_ids,
        handled_by: isTerminalRequestStatus(row.status) ? null : row.handled_by ?? null,
        handled_at: isTerminalRequestStatus(row.status) || !row.handled_at ? null : toIso(row.handled_at),
        handled_by_name: row.handled_by && !isTerminalRequestStatus(row.status) ? holderNames.get(row.handled_by) ?? null : null,
        review_lane: row.review_lane, category: row.category, reported_incident: row.reported_incident, people_affected: row.people_affected,
        needs_rescue: row.needs_rescue, needs_relief_supplies: row.needs_relief_supplies,
        ...(isRelief(facts) ? { relief_items_text: row.relief_items_text ?? null } : {}),
        ...(row.supply_pending ? { supply_pending: true } : {}),
        ...(row.reporter_outcome_json ? { reporter_outcome: { event_type: row.reporter_outcome_json.event_type, occurred_at: toIso(row.reporter_outcome_json.occurred_at) } } : {}),
        received_at: toIso(row.received_at), declared_danger: row.declared_danger,
        priority_advisory: ruleView,
        ai_priority_advisory: aiView,
        fast_track: assessFastTrack({
          status: row.status, reviewLane: row.review_lane,
          peopleAffected: countOrNull(row.people_affected),
          declaredDanger: row.declared_danger,
          ruleAdvisory: ruleView, aiAdvisory: aiView,
        }),
        overdue: row.overdue, reporter_contact_phone: row.reporter_contact_phone,
        approx_location: { longitude: Number(row.longitude), latitude: Number(row.latitude) },
        staff_flags: row.proxy_activity_flags ?? [],
      };
    });
    const next = more && page.length ? page[page.length - 1]! : undefined;
    return {
      items, more,
      ...(next ? { cursor: encodeKeysetCursor([next.cursor_received_at], next.id, filters) } : {}),
      generated_at: new Date().toISOString(),
    };
  }

  async detail(requestId: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const row = await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_DETAIL_READ');
    const [subjectRows, eventPage, attempts, decisionRows, missionRows, missionHistory, evidenceRows, canonicalRows, duplicateRows, advisoryRows, reporterOutcome, supplyFacts] = await Promise.all([
      this.dataSource.query(
        `SELECT people_affected,children_count,elderly_count,location_source,location_accuracy_m,location_captured_at,
                ST_X(location::geometry) AS longitude,ST_Y(location::geometry) AS latitude,
                reporter_relationship,beneficiary_contact_phone,alternate_contact_name,alternate_contact_phone,
                information_source,last_known_situation_at,contactability,household_reference_note
           FROM request_subject WHERE request_id=$1`, [row.id],
      ) as Promise<Array<Record<string, unknown>>>,
      this.staffEvents(this.dataSource, row.id, undefined, 50, session),
      this.contactAttemptsPage(this.dataSource, row.id, undefined, 20),
      this.dataSource.query(
        `SELECT outcome,basis,reviewer_user_id,concurring_user_id,reason,reason_kind,decided_at
           FROM verification_decision WHERE request_id=$1 ORDER BY decided_at DESC,id DESC LIMIT 1`, [row.id],
      ) as Promise<Array<Record<string, unknown>>>,
      this.dataSource.query(
        `SELECT m.id,m.status,m.mission_kind,m.created_at,m.team_id,t.name AS team_name,
                ${teamPhoneSql()} AS team_contact_phone,${teamLeaderIdSql()} AS leader_id
           FROM mission_request_projection m JOIN rescue_team t ON t.id=m.team_id
          WHERE m.request_id=$1 AND m.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE') ORDER BY m.created_at,m.id LIMIT 6`, [row.id],
      ) as Promise<Array<Record<string, unknown>>>,
      this.dataSource.query(
        `SELECT m.id,CASE WHEN m.parent_status='DECLINED' THEN m.parent_status ELSE m.status END AS status,
                m.version,m.is_routed,m.work_cycle,m.mission_kind,m.created_at,m.team_id,t.name AS team_name,${teamPhoneSql()} AS team_contact_phone,${teamLeaderIdSql()} AS leader_id,t.reporting_mode AS team_reporting_mode,m.suggested_team_id,m.override_reason,
                EXISTS (SELECT 1 FROM mission_request_projection completed
                         WHERE completed.request_id=$1 AND completed.work_cycle=$2 AND completed.status='COMPLETED') AS has_completed_mission_in_current_cycle,
                e.to_status AS last_status,e.occurred_at AS last_occurred_at,e.reason AS last_reason,coalesce(m.stop_outcome_note,e.outcome_note) AS last_outcome_note,e.recorded_basis,e.reported_by
           FROM mission_request_projection m JOIN rescue_team t ON t.id=m.team_id
           LEFT JOIN LATERAL (SELECT * FROM (
             SELECT id,to_status,occurred_at,reason,outcome_note,recorded_basis,reported_by FROM mission_event
              WHERE mission_id=m.id AND (NOT m.is_routed OR (m.parent_status='DECLINED' AND to_status='DECLINED'))
             UNION ALL SELECT id,to_status,occurred_at,note AS reason,note AS outcome_note,recorded_basis,reported_by FROM mission_stop_event WHERE stop_id=m.stop_id
           ) progress ORDER BY occurred_at DESC,id DESC LIMIT 1) e ON true
          WHERE m.request_id=$1 ORDER BY m.created_at DESC,m.id DESC LIMIT 21`, [row.id, row.work_cycle],
      ) as Promise<Array<Record<string, unknown>>>,
      this.dataSource.query(
        `SELECT id,state,size_bytes,detected_mime,checksum,created_at FROM evidence_metadata WHERE request_id IN (${visibleEvidenceRequestIdsSql}) AND state='READY' ORDER BY created_at DESC,id DESC LIMIT 6`, [row.id],
      ) as Promise<Array<Record<string, unknown>>>,
      row.canonical_request_id ? this.scopedRequestSummary(row.canonical_request_id, session) : Promise.resolve([]),
      this.duplicatesPage(this.dataSource, row.id, undefined, 20, session),
      this.dataSource.query(
        `SELECT id,model,status,request_version,input_hash,risk_score,reason_codes,extracted_json,review_status,review_by_user_id,review_at,review_note,error_code,created_at
           FROM ai_advisory WHERE request_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1`, [row.id],
      ) as Promise<Array<Record<string, unknown>>>,
      latestReporterOutcome(this.dataSource, row.id, row.work_cycle),
      this.dataSource.query(
        `SELECT r.relief_items_text,e.payload->'approved_facts'->>'description' AS description,
          ${pendingSupplySql} AS supply_pending
           FROM assistance_request r LEFT JOIN request_event e ON e.id=r.verification_revision AND e.request_id=r.id
          WHERE r.id=$1 AND r.work_cycle=$2 AND r.needs_relief_supplies`, [row.id, row.work_cycle],
      ) as Promise<Array<{ supply_pending: boolean; relief_items_text: string | null; description: string | null }>>,
    ]);
    const subject = subjectRows[0];
    if (!subject) throw new AppError('INTERNAL_ERROR', { status: 500 });
    const assessmentFacts = {
      incidentCategoryCode: row.incident_category_code,
      description: row.description,
      reliefItemsText: row.relief_items_text,
      reporterDeclaredDanger: row.reporter_declared_danger,
      peopleAffected: countOrNull(subject.people_affected),
      childrenCount: countOrNull(subject.children_count),
      elderlyCount: countOrNull(subject.elderly_count),
      needsRescue: row.needs_rescue,
      needsReliefSupplies: row.needs_relief_supplies,
    };
    const requestPriorityAdvisory = priorityAdvisory(assessmentFacts);
    const advisory = currentAiAdvisory(advisoryRows[0], assessmentFacts, Number(row.work_cycle));
    const aiView = aiPriorityAdvisory(advisory);
    const safeEvents = await this.restrictEvents(eventPage.items, session);
    const flagViews = safeEvents.filter((event) => event.event_type === 'PROXY_ACTIVITY_FLAG').map((event) => ({
      event_id: event.id, occurred_at: event.occurred_at,
      flags: Array.isArray(asObject(event.payload).flags) ? asObject(event.payload).flags : [],
      distinct_locations_approx_100m: asObject(event.payload).distinct_locations_approx_100m ?? 0,
      rejected_count: asObject(event.payload).rejected_count ?? 0,
      recent_request_ids: asObject(event.payload).recent_request_ids ?? [],
      rejected_request_ids: asObject(event.payload).rejected_request_ids ?? [],
    }));
    const [claim] = await this.dataSource.query(
      `SELECT handled_by,handled_at,
        (SELECT jsonb_build_object('id',e.id,'occurred_at',e.occurred_at)
           FROM request_event e WHERE e.request_id=$1 AND e.event_type='AUTHORITY_REFERRED'
             AND COALESCE((e.payload->>'work_cycle')::int,1)=assistance_request.work_cycle
           ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1) AS current_referral,
        EXISTS (
        SELECT 1 FROM request_event e WHERE e.request_id=$1 AND e.event_type='SUPPLEMENT_REVIEW'
          AND e.payload->>'priority_review_required'='true' AND e.occurred_at > COALESCE((
            SELECT max(p.occurred_at) FROM request_event p WHERE p.request_id=$1
              AND p.event_type IN ('REQUEST_TRIAGED','PRIORITY_CHANGED','PRIORITY_REDUCED')), '-infinity'::timestamptz)
      ) AS priority_review_required FROM assistance_request WHERE id=$1`, [row.id],
    ) as Array<{ handled_by: string | null; handled_at: Date | string | null; current_referral?: { id: string; occurred_at: string } | null; priority_review_required?: boolean }>;
    const terminal = isTerminalRequestStatus(row.status);
    const names = await lookupDisplayNames(this.sessions, [
      terminal ? null : claim?.handled_by,
      ...[...missionRows, ...missionHistory].map(m => typeof m.leader_id === 'string' ? m.leader_id : null),
    ]);
    const holderName = claim?.handled_by && !terminal ? names.get(claim.handled_by) ?? null : null;
    const missionContact = ({ leader_id, ...mission }: Record<string, unknown>) => ({
      ...mission, leader_name: typeof leader_id === 'string' ? names.get(leader_id) ?? null : null,
      created_at: toIso(mission.created_at as Date | string),
    });
    return {
      handled_by: terminal ? null : claim?.handled_by ?? null,
      handled_at: terminal || !claim?.handled_at ? null : toIso(claim.handled_at),
      handled_by_name: holderName,
      current_referral: claim?.current_referral ?? null,
      priority_review_required: claim?.priority_review_required === true,
      ...(reporterOutcome ? { reporter_outcome: { event_type: reporterOutcome.event_type, occurred_at: toIso(reporterOutcome.occurred_at) } } : {}),
      id: row.id, tracking_code: row.tracking_code, report_mode: row.report_mode,
      status: row.status, version: Number(row.version), work_cycle: Number(row.work_cycle),
      priority: row.priority, priority_basis: row.priority_basis, review_lane: row.review_lane,
      category: row.incident_category_code, reported_incident: row.reported_incident, description: row.description,
      reliefItemsText: row.relief_items_text,
        campaign_id: row.campaign_id, campaign_match_state: row.campaign_match_state,
        campaign_candidate_ids: row.campaign_candidate_ids, received_at: toIso(row.received_at),
      declared_danger: row.reporter_declared_danger,
      needs_rescue: row.needs_rescue, needs_relief_supplies: row.needs_relief_supplies,
      ...await splitLinks(this.dataSource, row.id),
      supply_pending: supplyFacts[0]?.supply_pending === true,
      ...(isRelief(assessmentFacts) ? {
        relief_items_text: row.relief_items_text ?? null,
        relief_items: (aiView?.relief
          ? (asObject(advisory?.extracted_json).relief_facts as ReliefFacts).items
          : reliefRules(reliefInput(assessmentFacts)).items).filter(item => item.category !== 'UNKNOWN'),
        relief_priority_reasons: (aiView?.relief ?? requestPriorityAdvisory.relief)?.reasons ?? [],
      } : {}),
      supply_categories: supplyFacts[0]
        ? statedSupplyCategoriesForRequest(supplyFacts[0].relief_items_text, supplyFacts[0].description) : [],
      description_supply_terms: descriptionSupplyHint(row),
      priority_advisory: requestPriorityAdvisory,
      ai_priority_advisory: aiView,
      fast_track: assessFastTrack({
        status: row.status, reviewLane: row.review_lane,
        peopleAffected: countOrNull(subject.people_affected), declaredDanger: row.reporter_declared_danger,
        ruleAdvisory: requestPriorityAdvisory, aiAdvisory: aiView,
        pendingSupplement: await hasPendingSupplement(this.dataSource, row.id),
        possibleDuplicate: await hasPossibleDuplicate(this.dataSource, row.id, session.grants),
      }),
      reporter: { user_id: row.reporter_user_id, name: row.reporter_name, contact_phone: row.reporter_contact_phone },
      subject: {
        people_affected: subject.people_affected,
        children_count: subject.children_count, elderly_count: subject.elderly_count,
        location: { type: 'Point', coordinates: [Number(subject.longitude), Number(subject.latitude)], source: subject.location_source, accuracy_m: subject.location_accuracy_m, captured_at: subject.location_captured_at == null ? null : toIso(subject.location_captured_at as Date | string) },
        reporter_relationship: subject.reporter_relationship, beneficiary_contact_phone: subject.beneficiary_contact_phone,
        alternate_contact: { name: subject.alternate_contact_name, phone: subject.alternate_contact_phone },
        information_source: subject.information_source,
        last_known_situation_at: subject.last_known_situation_at == null ? null : toIso(subject.last_known_situation_at as Date | string),
        contactability: subject.contactability, household_reference_note: subject.household_reference_note,
      },
      proxy_activity_flags: flagViews,
      timeline: { items: safeEvents.map((event) => eventView(event)), more: eventPage.more },
      contact_attempts: { items: attempts.items, more: attempts.more },
      verification_decision: decisionRows[0] ? decisionView(decisionRows[0]) : null,
      active_missions: { items: missionRows.slice(0, 5).map(missionContact), more: missionRows.length > 5 },
      mission_history: {
        items: missionHistory.slice(0, 20).map((mission) => ({ ...missionContact(mission), last_occurred_at: mission.last_occurred_at == null ? null : toIso(mission.last_occurred_at as Date | string) })),
        more: missionHistory.length > 20,
        has_completed_mission_in_current_cycle: missionHistory[0]?.has_completed_mission_in_current_cycle === true,
      },
      ai_advisory: advisory ? {
        ...advisory, created_at: toIso(advisory.created_at as Date | string),
        review_at: advisory.review_at == null ? null : toIso(advisory.review_at as Date | string),
        human_review_required: true,
      } : null,
      evidence: { items: evidenceRows.slice(0, 5).map((evidence) => ({ ...evidence, created_at: toIso(evidence.created_at as Date | string) })), more: evidenceRows.length > 5 },
      canonical: canonicalRows[0] ?? null,
      duplicates: { items: duplicateRows.items, more: duplicateRows.more },
    };
  }

  async events(requestId: string, query: RequestOperationPageDto, request: Request, sessionOverride?: ReporterSession): Promise<Record<string, unknown>> {
    const session = sessionOverride ?? await this.sessions.require(request);
    await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_DETAIL_READ');
    const page = await this.staffEvents(this.dataSource, requestId, query.cursor, query.limit ?? 50, session);
    const items = await this.restrictEvents(page.items, session);
    return { items: items.map((event) => eventView(event)), more: page.more, ...(page.cursor ? { cursor: page.cursor } : {}) };
  }

  async contactAttempts(requestId: string, query: RequestOperationPageDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_DETAIL_READ');
    return this.contactAttemptsPage(this.dataSource, requestId, query.cursor, query.limit ?? 50);
  }

  async duplicates(requestId: string, query: RequestOperationPageDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_DETAIL_READ');
    return this.duplicatesPage(this.dataSource, requestId, query.cursor, query.limit ?? 50, session);
  }

  async evidence(requestId: string, query: RequestOperationPageDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_DETAIL_READ');
    const filters = { request_id: requestId, state: 'READY' };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const limit = query.limit ?? 50;
    const rows = await this.dataSource.query(
      `SELECT id,state,size_bytes,detected_mime,checksum,created_at,
              to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at
         FROM evidence_metadata WHERE request_id IN (${visibleEvidenceRequestIdsSql}) AND state='READY'
          AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid))
        ORDER BY created_at DESC,id DESC LIMIT $4`,
      [requestId, cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1],
    ) as Array<Record<string, unknown> & { id: string; created_at: Date | string; cursor_created_at: string }>;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    return {
      items: page.map((row) => ({ id: row.id, state: row.state, size_bytes: Number(row.size_bytes), detected_mime: row.detected_mime, checksum: row.checksum, created_at: toIso(row.created_at) })),
      more, ...(next ? { cursor: encodeKeysetCursor([next.cursor_created_at], next.id, filters) } : {}),
    };
  }

  async missions(requestId: string, query: RequestOperationPageDto, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_DETAIL_READ');
    const filters = { request_id: requestId, active: true };
    const cursor = query.cursor ? decodeKeysetCursor(query.cursor, filters) : undefined;
    const limit = query.limit ?? 50;
    const rows = await this.dataSource.query(
      `SELECT id,status,team_id,created_at,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at
         FROM mission_request_projection WHERE request_id=$1 AND status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')
          AND ($2::timestamptz IS NULL OR (created_at,id)>($2::timestamptz,$3::uuid))
        ORDER BY created_at,id LIMIT $4`,
      [requestId, cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1],
    ) as Array<Record<string, unknown> & { id: string; created_at: Date | string; cursor_created_at: string }>;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    return { items: page.map((row) => ({ id: row.id, status: row.status, team_id: row.team_id, created_at: toIso(row.created_at) })), more,
      ...(next ? { cursor: encodeKeysetCursor([next.cursor_created_at], next.id, filters) } : {}) };
  }

  async duplicateCandidates(requestId: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const source = await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_VERIFY');
    return this.findCandidates(source, session, false);
  }

  async verificationCandidates(requestId: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const source = await this.persistence.staffRequest(this.dataSource, requestId, session, 'REQUEST_VERIFY');
    return this.findCandidates(source, session, true);
  }

  private async findCandidates(source: OperationRequestRow, session: ReporterSession, independentOnly: boolean): Promise<Record<string, unknown>> {
    const values: unknown[] = [source.id, source.received_at];
    const scope = scopeSql(session.grants, 'REQUEST_VERIFY', values, 'candidate');
    const independence = independentOnly
      ? `AND (target.reporter_user_id IS NULL OR candidate.reporter_user_id IS DISTINCT FROM target.reporter_user_id)
         AND (target.reporter_contact_phone IS NULL OR candidate.reporter_contact_phone IS DISTINCT FROM target.reporter_contact_phone)
         AND (target.source_ip_hash IS NULL OR candidate.source_ip_hash IS DISTINCT FROM target.source_ip_hash)`
      : '';
    const rows = await this.dataSource.query(
      `SELECT candidate.id,COALESCE(candidate.dispatch_code,candidate.tracking_code) AS tracking_code,candidate.status,candidate.review_lane,candidate.received_at,
              candidate.incident_category_code AS category,
              round(ST_Distance(subject.location,other.location)::numeric,1)::float8 AS distance_m
         FROM assistance_request target JOIN request_subject subject ON subject.request_id=target.id
         JOIN assistance_request candidate ON candidate.id<>target.id
         JOIN request_subject other ON other.request_id=candidate.id
        WHERE target.id=$1 AND candidate.status NOT IN ('DUPLICATE','REJECTED','CANCELLED')
          AND candidate.incident_category_code=target.incident_category_code
          AND ${duplicateSimilaritySql}
          AND candidate.received_at BETWEEN $2::timestamptz-interval '24 hours' AND $2::timestamptz+interval '24 hours'
          AND ST_DWithin(subject.location,other.location,1000) AND ${scope} ${independence}
        ORDER BY candidate.received_at,candidate.id LIMIT 21`,
      values,
    ) as Array<Record<string, unknown> & { received_at: Date | string }>;
    return { items: rows.slice(0, 20).map((row) => ({ ...row, received_at: toIso(row.received_at) })), more: rows.length > 20 };
  }

  private async scopedRequestSummary(requestId: string, session: ReporterSession): Promise<Array<Record<string, unknown>>> {
    const rows = await this.dataSource.query(
      `SELECT id,COALESCE(dispatch_code,tracking_code) AS tracking_code,status,campaign_id FROM assistance_request WHERE id=$1`, [requestId],
    ) as Array<Record<string, unknown> & { campaign_id: string | null }>;
    const row = rows[0];
    if (!row) return [];
    if (!canAccessRequest(session, 'REQUEST_DETAIL_READ', row)) return [];
    return [{ id: row.id, tracking_code: row.tracking_code, status: row.status, campaign_id: row.campaign_id }];
  }

  /** Resolves display names of claim holders through Identity; a lookup failure leaves names empty rather than failing the read. */

  private async staffEvents(
    queryable: Pick<DataSource | EntityManager, 'query'>, requestId: string, rawCursor: string | undefined, limit: number,
    session: ReporterSession,
  ): Promise<{ items: RequestEventRow[]; more: boolean; cursor?: string }> {
    const filters = { request_id: requestId, visibility: 'STAFF_TIMELINE', user_id: session.userId };
    const cursor = rawCursor ? decodeKeysetCursor(rawCursor, filters) : undefined;
    const rows = await queryable.query(
      `WITH paged AS (
         SELECT id,event_type,visibility,from_status,to_status,reason,payload,occurred_at,actor_user_id,
                to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_occurred_at
           FROM request_event WHERE request_id=$1
            AND ($2::timestamptz IS NULL OR (occurred_at,id)<($2::timestamptz,$3::uuid))
          ORDER BY occurred_at DESC,id DESC LIMIT $4
       )
       SELECT p.*,
              t.name AS mission_team_name,
              m.mission_kind AS mission_kind,
              me.to_status AS mission_to_status,
              me.reason AS mission_reason,
              me.outcome_note AS mission_outcome_note,
              me.recorded_basis AS mission_recorded_basis,
              me.reported_by AS mission_reported_by
         FROM paged p
         LEFT JOIN mission m ON m.id = CASE
           WHEN (p.payload->>'mission_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           THEN (p.payload->>'mission_id')::uuid
           ELSE NULL
         END
         LEFT JOIN rescue_team t ON t.id = m.team_id
         LEFT JOIN LATERAL (
           SELECT to_status,reason,outcome_note,recorded_basis,reported_by
             FROM mission_event
            WHERE mission_id=m.id
              AND occurred_at <= p.occurred_at + interval '1 second'
            ORDER BY occurred_at DESC,id DESC LIMIT 1
         ) me ON p.event_type='MISSION_PROGRESS_UPDATED' AND m.id IS NOT NULL
        ORDER BY p.occurred_at DESC,p.id DESC`,
      [requestId, cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1],
    ) as RequestEventRow[];
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    return { items: page, more, ...(next ? { cursor: encodeKeysetCursor([next.cursor_occurred_at], next.id, filters) } : {}) };
  }

  private async contactAttemptsPage(
    queryable: Pick<DataSource | EntityManager, 'query'>, requestId: string, rawCursor: string | undefined, limit: number,
  ): Promise<{ items: Array<Record<string, unknown>>; more: boolean; cursor?: string }> {
    const filters = { request_id: requestId, visibility: 'STAFF' };
    const cursor = rawCursor ? decodeKeysetCursor(rawCursor, filters) : undefined;
    const rows = await queryable.query(
      `SELECT id,contact_target,outcome,note,actor_user_id,attempted_at,
              to_char(attempted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_attempted_at
         FROM contact_attempt WHERE request_id=$1
          AND ($2::timestamptz IS NULL OR (attempted_at,id)<($2::timestamptz,$3::uuid))
        ORDER BY attempted_at DESC,id DESC LIMIT $4`,
      [requestId, cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1],
    ) as Array<Record<string, unknown> & { id: string; attempted_at: Date | string; cursor_attempted_at: string }>;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    return { items: page.map((row) => ({ id: row.id, contact_target: row.contact_target, outcome: row.outcome, note: row.note, actor_user_id: row.actor_user_id, attempted_at: toIso(row.attempted_at) })),
      more, ...(next ? { cursor: encodeKeysetCursor([next.cursor_attempted_at], next.id, filters) } : {}) };
  }

  private async duplicatesPage(
    queryable: Pick<DataSource | EntityManager, 'query'>, requestId: string, rawCursor: string | undefined, limit: number,
    session: ReporterSession,
  ): Promise<{ items: Array<Record<string, unknown>>; more: boolean; cursor?: string }> {
    const filters = filtersHash(session.grants, session.userId, { request_id: requestId }, 'duplicates');
    const cursor = rawCursor ? decodeKeysetCursor(rawCursor, filters) : undefined;
    const values: unknown[] = [requestId];
    const scope = scopeSql(session.grants, 'REQUEST_DETAIL_READ', values, 'child');
    const cursorTimeIndex = values.length + 1;
    values.push(cursor?.sort[0] ?? null, cursor?.id ?? null, limit + 1);
    const rows = await queryable.query(
      `SELECT child.id,COALESCE(child.dispatch_code,child.tracking_code) AS tracking_code,child.status,child.received_at,
              to_char(child.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_received_at
         FROM assistance_request child WHERE child.canonical_request_id=$1 AND ${scope}
          AND ($${cursorTimeIndex}::timestamptz IS NULL OR (child.received_at,child.id)>($${cursorTimeIndex}::timestamptz,$${cursorTimeIndex + 1}::uuid))
        ORDER BY child.received_at,child.id LIMIT $${values.length}`,
      values,
    ) as Array<Record<string, unknown> & { id: string; received_at: Date | string; cursor_received_at: string }>;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = more ? page.at(-1) : undefined;
    return { items: page.map((row) => ({ id: row.id, tracking_code: row.tracking_code, status: row.status, received_at: toIso(row.received_at) })),
      more, ...(next ? { cursor: encodeKeysetCursor([next.cursor_received_at], next.id, filters) } : {}) };
  }

  private async restrictEvents(events: RequestEventRow[], session: ReporterSession): Promise<RequestEventRow[]> {
    const ids = [...new Set(events.flatMap((event) => relatedRequestIds(asObject(event.payload))))];
    if (!ids.length) return events;
    const values: unknown[] = [ids];
    const scope = scopeSql(session.grants, 'REQUEST_DETAIL_READ', values, 'r');
    const rows = await this.dataSource.query(
      `SELECT r.id FROM assistance_request r WHERE r.id=ANY($1::uuid[]) AND ${scope}`,
      values,
    ) as Array<{ id: string }>;
    const allowed = new Set(rows.map((row) => row.id));
    return events.map((event) => ({ ...event, payload: restrictEventPayload(event, allowed) }));
  }
}
