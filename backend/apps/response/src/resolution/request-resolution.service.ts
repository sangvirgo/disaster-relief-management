import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, type IdempotentOutcome, type IdempotentResult } from '@c48/technical/idempotency/idempotency';
import { LogisticsCycleClient, type FulfillmentNeedEvidence, type ResolutionOutcomeBasis } from '../integrations/logistics/logistics-cycle.client';
import { ReporterSessionService, type ReporterSession } from '../requests/reporter-session';
import { cleanText } from '../operations/request-operations.helpers';
import { automaticCandidatesSql } from './request-resolution.candidates';
import { assertResolutionReady, type ResolutionMissionEvidence, type ResolutionNeedEvidence } from './request-resolution.rules';
import type { ResolveRequestDto } from './request-resolution.dto';
import { RequestResolutionFinalizer } from './request-resolution-finalizer.service';
import { latestReporterOutcome } from '../requests/reporter-outcome';
import { assertRequestPermission, canAccessRequest } from '../requests/request-scope';
import { statedSupplyCategoriesForRequest } from '@c48/technical/text/stated-supply-categories';

type OperationRequest = Request & { idempotencyKey?: string };
interface RequestRow {
  id: string;
  status: string;
  version: number;
  work_cycle: number;
  campaign_id: string | null;
  reporter_user_id: string | null;
  logistics_admitted_at: Date | string | null;
}
export interface AutomaticResolutionCandidate extends RequestRow {
  coordinator_user_id: string;
  routed_mission_id: string | null;
  route_campaign_id: string | null;
  route_has_supply: boolean;
  needs_relief_supplies: boolean;
  relief_items_text?: string | null;
  approved_description?: string | null;
}
interface MissionEvidenceRow {
  mission_kind: string;
  status: string;
  has_outcome_evidence: boolean;
  failure_reviewed: boolean;
}
interface InternalOperation {
  id: string;
  actor_user_id: string;
  kind: 'RESOLUTION' | 'CANCELLATION';
  state: 'PENDING' | 'ABORTING' | 'COMPLETED' | 'ABORTED';
  request_id: string;
  work_cycle: number;
  request_status: string;
  campaign_id: string | null;
  outcome_basis: ResolutionOutcomeBasis | null;
  automatic?: boolean;
  relief_items_text?: string | null;
  approved_description?: string | null;
  version: number;
}

const resolvableStatuses = ['TRIAGED', 'DISPATCHED', 'IN_PROGRESS'];

function normalizeNeeds(needs: readonly FulfillmentNeedEvidence[]): ResolutionNeedEvidence[] {
  return needs.map(({ status, delivered, reserved, unsettledIssued }) => ({ status, delivered, reserved, unsettledIssued }));
}

@Injectable()
export class RequestResolutionService {
  private readonly logger = new Logger(RequestResolutionService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: IdempotencyService,
    private readonly sessions: ReporterSessionService,
    private readonly logistics: LogisticsCycleClient,
    private readonly finalizer: RequestResolutionFinalizer,
  ) {}

  async resolve(
    requestId: string, dto: ResolveRequestDto, key: string, request: OperationRequest,
  ): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    if (!['RESCUE_COMPLETED', 'SUPPLY_ONLY', 'NO_ACTION_REQUIRED'].includes(dto.outcome_basis)) {
      throw new AppError('RESOLUTION_BASIS_INVALID', { status: 409 });
    }
    const reason = cleanText(dto.resolution_reason, true)!;
    const preflightRows = await this.dataSource.query(
      `SELECT id,status,version,work_cycle,campaign_id,reporter_user_id,logistics_admitted_at
         FROM assistance_request WHERE id=$1`, [requestId],
    ) as RequestRow[];
    const preflight = preflightRows[0];
    if (!preflight) throw new AppError('NOT_FOUND', { status: 404 });
    assertRequestPermission(session, 'REQUEST_RESOLVE', preflight);
    const scopeKey = `response.request-resolve:${requestId}:${session.userId}`;
    const command = 'response.requests.resolve';
    const requestHash = canonicalRequestHash({ request_id: requestId, actor_user_id: session.userId, dto });
    const existingKeys = await this.dataSource.query(
      `SELECT 1 FROM idempotency_record WHERE scope_key=$1 AND command=$2 AND idempotency_key=$3`,
      [scopeKey, command, key],
    ) as unknown[];
    const needs = existingKeys.length > 0 || preflight.logistics_admitted_at === null
      ? []
      : normalizeNeeds(await this.logistics.fulfillment(requestId, Number(preflight.work_cycle), request, preflight.campaign_id));

    const result = await this.idempotency.execute(this.dataSource, {
      scopeKey,
      command,
      key,
      requestHash,
      execute: async (manager) => {
        const outcome = await this.createResolutionIntent(manager, requestId, dto.expected_version, reason, dto.outcome_basis, needs, session, dto.close_after_resolution, false, dto.referral_event_id);
        return outcome;
      },
      replay: async (_manager, resource) => {
        if (resource?.type !== 'resolution_intent') throw new AppError('INTERNAL_ERROR', { status: 500 });
        return { operation_id: resource.id, state: 'PENDING' };
      },
    });
    const operationId = result.value.operation_id;
    if (typeof operationId === 'string' && !result.replay) {
      try { await this.finalizer.completePending(operationId); }
      catch (error) { this.logDeferred(operationId, error); }
    }
    return result;
  }

  /**
   * Closes one request right after its completing mission or routed SOS stop has committed.
   * Guards are the same as the recovery scan; a false result means the request is not ready yet.
   */
  async autoResolveRequest(requestId: string): Promise<boolean> {
    const [candidate] = await this.dataSource.query(automaticCandidatesSql, [null, requestId, 1]) as AutomaticResolutionCandidate[];
    if (!candidate) return false;
    return this.autoResolve(candidate);
  }

  /**
   * Fire-and-forget entry for command handlers that have just committed a completing mission or routed stop.
   * The mission response does not wait for Logistics; a failure is logged and the recovery scan retries it.
   */
  scheduleAutomaticResolution(requestId: string): void {
    void this.autoResolveRequest(requestId).catch((error: unknown) => {
      const code = error instanceof AppError ? error.code : 'UNEXPECTED';
      this.logger.warn(`Automatic resolution deferred (${code}) for request ${requestId}`);
    });
  }

  async autoResolve(candidate: AutomaticResolutionCandidate): Promise<boolean> {
    const { id, version, work_cycle: workCycle, coordinator_user_id: coordinatorId } = candidate;
    const grants = await this.sessions.requestCoordinatorGrants(candidate.campaign_id);
    const userIds = new Set([coordinatorId, ...grants.map((grant) => grant.user_id)]);
    const session = [...userIds].map((userId) => ({ userId, grants: grants.filter((grant) => grant.user_id === userId) }))
      .find((actor) => canAccessRequest(actor, 'REQUEST_RESOLVE', candidate) && (!candidate.routed_mission_id ||
        canAccessRequest(actor, 'REQUEST_RESOLVE', { campaign_id: candidate.route_campaign_id })));
    if (!session) return false;

    const routedSupplyMission = candidate.route_has_supply ? candidate.routed_mission_id : null;
    const statedCategories = statedSupplyCategoriesForRequest(candidate.relief_items_text, candidate.approved_description);
    if ((candidate.needs_relief_supplies || candidate.logistics_admitted_at !== null || routedSupplyMission) &&
        !await this.logistics.automaticResolutionReady(id, Number(workCycle), routedSupplyMission, statedCategories)) return false;

    let outcome: IdempotentOutcome<Record<string, unknown>>;
    try {
      // Logistics preflight verifies the rescue basis's stock conditions above. The finalizer seals under the
      // Logistics cycle lock and verifies them again before committing either reporter-visible transition.
      outcome = await this.dataSource.transaction((manager) => this.createResolutionIntent(
        manager, id, Number(version), 'Đội đã báo hoàn thành nhiệm vụ; hệ thống tự động kết thúc xử lý và đóng hồ sơ SOS.',
        'RESCUE_COMPLETED', [], session, true, true,
      ));
    } catch (error) {
      if (error instanceof AppError && (error.status === 404 || error.status === 409)) return false;
      throw error;
    }
    const operationId = outcome.value.operation_id as string;
    try { await this.finalizer.completePending(operationId); }
    catch (error) { this.logDeferred(operationId, error); }
    return true;
  }

  async operation(operationId: string, request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    const rows = await this.dataSource.query(
      `SELECT i.id,i.kind,i.state,i.request_id,i.work_cycle,i.version,i.actor_user_id,r.status AS request_status,
              r.campaign_id
         FROM resolution_intent i JOIN assistance_request r ON r.id=i.request_id WHERE i.id=$1`, [operationId],
    ) as InternalOperation[];
    const row = rows[0];
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    const permission = row.kind === 'CANCELLATION' ? 'REQUEST_CANCEL' : 'REQUEST_RESOLVE';
    assertRequestPermission(session, permission, row);
    return this.publicOperation(row);
  }

  async internalOperation(intentId: string): Promise<Record<string, unknown>> {
    const rows = await this.dataSource.query(
      `SELECT i.id,i.kind,i.state,i.request_id,i.work_cycle,i.version,i.actor_user_id,r.status AS request_status,
              r.campaign_id,r.relief_items_text,approved.payload->'approved_facts'->>'description' AS approved_description,
              (SELECT e.payload->>'outcome_basis' FROM request_event e
                WHERE e.request_id=i.request_id AND e.event_type='RESOLUTION_INTENT_CREATED'
                  AND e.payload->>'intent_id'=i.id::text ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1) AS outcome_basis,
              COALESCE((SELECT e.payload->>'automatic'='true' FROM request_event e
                WHERE e.request_id=i.request_id AND e.event_type='RESOLUTION_INTENT_CREATED'
                  AND e.payload->>'intent_id'=i.id::text ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1),false) AS automatic
         FROM resolution_intent i JOIN assistance_request r ON r.id=i.request_id
         LEFT JOIN request_event approved ON approved.id=r.verification_revision AND approved.request_id=r.id
        WHERE i.id=$1`, [intentId],
    ) as InternalOperation[];
    const row = rows[0];
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    return {
      id: row.id,
      actor_user_id: row.actor_user_id,
      kind: row.kind,
      state: row.state,
      request_id: row.request_id,
      work_cycle: Number(row.work_cycle),
      request_status: row.request_status,
      campaign_id: row.campaign_id,
      outcome_basis: row.outcome_basis,
      automatic: row.automatic === true,
      stated_categories: statedSupplyCategoriesForRequest(row.relief_items_text, row.approved_description),
    };
  }

  private async createResolutionIntent(
    manager: EntityManager,
    requestId: string,
    expectedVersion: number,
    reason: string,
    basis: ResolutionOutcomeBasis,
    needs: readonly ResolutionNeedEvidence[],
    session: ReporterSession,
    closeAfterResolution = false,
    automatic = false,
    referralEventId?: string,
  ): Promise<IdempotentOutcome<Record<string, unknown>>> {
    const rows = await manager.query(
      `SELECT id,status,version,work_cycle,campaign_id,reporter_user_id,logistics_admitted_at
         FROM assistance_request WHERE id=$1 FOR UPDATE`, [requestId],
    ) as RequestRow[];
    const row = rows[0];
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    assertRequestPermission(session, 'REQUEST_RESOLVE', row);
    if (referralEventId) {
      const referral = await manager.query(
        `SELECT 1 FROM request_event WHERE id=$1 AND request_id=$2 AND event_type='AUTHORITY_REFERRED'
          AND COALESCE((payload->>'work_cycle')::int,1)=$3`, [referralEventId, requestId, row.work_cycle],
      ) as unknown[];
      if (basis !== 'NO_ACTION_REQUIRED' || !referral.length)
        throw new AppError('RESOLUTION_BASIS_INVALID', { status: 409, userMessage: 'Lần chuyển giao không thuộc đợt xử lý hiện tại.' });
    }
    if (!resolvableStatuses.includes(row.status)) {
      const referrals = basis === 'NO_ACTION_REQUIRED' && ['VERIFYING', 'VERIFIED'].includes(row.status)
        ? await manager.query("SELECT 1 FROM request_event WHERE request_id=$1 AND event_type='AUTHORITY_REFERRED' AND COALESCE((payload->>'work_cycle')::int,1)=$2 LIMIT 1", [requestId, row.work_cycle]) as unknown[]
        : [];
      if (!referrals.length) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
    }
    if (Number(row.version) !== expectedVersion) throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(row.version) } });
    if (automatic) {
      // An explicit staff abort keeps this cycle available for a manual decision.
      const aborted = await manager.query(
        "SELECT 1 FROM resolution_intent WHERE request_id=$1 AND work_cycle=$2 AND kind='RESOLUTION' AND state='ABORTED' LIMIT 1",
        [requestId, row.work_cycle],
      ) as unknown[];
      if (aborted.length || await latestReporterOutcome(manager, requestId, row.work_cycle)) {
        throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
      }
    }

    const pendingSupplements = await manager.query(
      `SELECT 1 FROM request_event supplement
        WHERE supplement.request_id=$1 AND supplement.event_type='REPORTER_SUPPLEMENT'
          AND supplement.payload->>'pending_review'='true'
          AND NOT EXISTS (SELECT 1 FROM request_event review WHERE review.request_id=supplement.request_id
            AND review.event_type='SUPPLEMENT_REVIEW' AND review.payload->>'reviewed_event_id'=supplement.id::text)
        LIMIT 1`, [requestId],
    ) as unknown[];
    const missionRows = await manager.query(
      `SELECT m.status,m.version,
              CASE WHEN m.is_routed AND EXISTS (
                SELECT 1 FROM mission route
                 LEFT JOIN mission_route_revision initial ON initial.mission_id=route.id AND initial.revision=1
                 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(initial.plan,route.route_plan)->'stops') visit
                 WHERE route.id=m.id AND visit->>'id'=m.request_id::text AND visit->>'needs_rescue'='false'
              ) THEN 'DELIVERY' ELSE m.mission_kind END AS mission_kind,
              (CASE WHEN m.is_routed THEN m.stop_outcome_note IS NOT NULL ELSE (EXISTS (SELECT 1 FROM mission_event me WHERE me.mission_id=m.id AND me.to_status='COMPLETED' AND me.outcome_note IS NOT NULL)
                OR EXISTS (SELECT 1 FROM evidence_metadata em WHERE em.mission_id=m.id AND em.state='READY')) END) AS has_outcome_evidence,
              EXISTS (SELECT 1 FROM request_event review WHERE review.request_id=m.request_id
                AND review.event_type='MISSION_FAILURE_REVIEW' AND review.payload->>'mission_id'=m.id::text
                AND review.payload->>'mission_version'=m.version::text) AS failure_reviewed
         FROM mission_request_projection m WHERE m.request_id=$1 AND m.work_cycle=$2 ORDER BY m.id`, [requestId, row.work_cycle],
    ) as MissionEvidenceRow[];
    const missions: ResolutionMissionEvidence[] = missionRows.map((mission) => ({
      status: mission.status,
      missionKind: mission.mission_kind,
      hasOutcomeEvidence: mission.has_outcome_evidence,
      failureReviewed: mission.failure_reviewed,
    }));
    const completed = missions.filter(m => m.status === 'COMPLETED');
    if (!automatic && basis === 'RESCUE_COMPLETED' && completed.length > 0 &&
        completed.every(m => m.missionKind === 'DELIVERY')) {
      throw new AppError('RESOLUTION_BASIS_INVALID', { status: 409 });
    }
    assertResolutionReady({ basis, reason, hasPendingSupplement: pendingSupplements.length > 0, missions, needs });

    const intents = await manager.query(
      `INSERT INTO resolution_intent
         (request_id,work_cycle,kind,actor_user_id,expected_request_version,previous_status,reason)
       VALUES ($1,$2,'RESOLUTION',$3,$4+1,$5,$6) RETURNING id`,
      [requestId, row.work_cycle, session.userId, expectedVersion, row.status, reason],
    ) as Array<{ id: string }>;
    const intent = intents[0];
    if (!intent) throw new AppError('INTERNAL_ERROR', { status: 500 });
    const [updated] = await manager.query(
      `UPDATE assistance_request SET status='RESOLVING',version=version+1
        WHERE id=$1 AND status=$2 AND version=$3 RETURNING id,version`,
      [requestId, row.status, expectedVersion],
    ) as [Array<{ id: string; version: number }>, number];
    if (!updated?.[0]) throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(row.version) } });
    await manager.query(
      `INSERT INTO request_event (request_id,actor_user_id,event_type,visibility,from_status,to_status,reason,payload)
       VALUES ($1,$2,'RESOLUTION_INTENT_CREATED','STAFF',$3,'RESOLVING',$4,$5::jsonb)`,
      [requestId, automatic ? null : session.userId, row.status, reason, JSON.stringify({
        intent_id: intent.id, outcome_basis: basis, ...(closeAfterResolution ? { close_after_resolution: true } : {}),
        ...(automatic ? { automatic: true, authorization_grant_user_id: session.userId } : {}),
      })],
    );
    return {
      status: 202,
      value: { operation_id: intent.id, state: 'PENDING' },
      resource: { type: 'resolution_intent', id: intent.id },
    };
  }

  private publicOperation(row: InternalOperation): Record<string, unknown> {
    return { operation_id: row.id, kind: row.kind, state: row.state, version: Number(row.version), request_id: row.request_id,
      work_cycle: Number(row.work_cycle), request_status: row.request_status };
  }

  private logDeferred(operationId: string, error: unknown): void {
    const code = error instanceof AppError ? error.code : 'UNEXPECTED';
    this.logger.warn(`Resolution finalization deferred (${code}) for operation ${operationId}`);
  }
}
