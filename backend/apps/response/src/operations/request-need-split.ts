import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { enqueueAiAdvisory } from '../ai/ai-advisory-input';
import { generateTrackingCode } from '../requests/request-intake.service';
import type { RequestOperationsPersistenceService } from './request-operations.persistence.service';
import { approvedFacts } from './request-operations.verification.helpers';

/** The part of an SOS that moves to its own child SOS. Rescue (life-threatening) and relief (goods) never share one SOS once verified. */
export type SplitNeed = 'RESCUE' | 'RELIEF';

export interface SplitBasis {
  basis: string;
  reviewerUserId: string;
  concurringUserId?: string | null;
}

export interface SplitResult {
  id: string;
  tracking_code: string;
  need: SplitNeed;
}

const openStatuses = ['SUBMITTED', 'VERIFYING', 'VERIFIED', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS', 'RESOLVING'];

/**
 * Applies the needs a coordinator confirmed while verifying. Rescue means danger to life, so it also sets the declared
 * danger flag. Returns the row's needs after the change; records a staff event only when something changed.
 */
export async function correctRequestNeeds(
  manager: EntityManager,
  persistence: RequestOperationsPersistenceService,
  row: { id: string; status: string; needs_rescue: boolean; needs_relief_supplies: boolean },
  need: 'RESCUE' | 'RELIEF' | 'BOTH' | undefined,
  actorUserId: string,
): Promise<{ needs_rescue: boolean; needs_relief_supplies: boolean }> {
  const current = { needs_rescue: Boolean(row.needs_rescue), needs_relief_supplies: Boolean(row.needs_relief_supplies) };
  if (!need) return current;
  const next = { needs_rescue: need !== 'RELIEF', needs_relief_supplies: need !== 'RESCUE' };
  if (next.needs_rescue === current.needs_rescue && next.needs_relief_supplies === current.needs_relief_supplies) return current;
  await manager.query(
    `UPDATE assistance_request SET needs_rescue=$2,needs_relief_supplies=$3,
            reporter_declared_danger=reporter_declared_danger AND $2,
            relief_items_text=CASE WHEN $3 THEN relief_items_text END
      WHERE id=$1`, [row.id, next.needs_rescue, next.needs_relief_supplies],
  );
  await persistence.insertEvent(manager, row.id, actorUserId, 'NEEDS_CORRECTED', 'STAFF', row.status, row.status, null, {
    previous: current, current: next,
  });
  return next;
}

/** True when the request would carry both needs, which a verified SOS may not. */
export function hasBothNeeds(row: { needs_rescue: boolean; needs_relief_supplies: boolean }): boolean {
  return Boolean(row.needs_rescue && row.needs_relief_supplies);
}

/**
 * Moves one need of `parentId` into a new, already verified child SOS in the same transaction (the parent row must be
 * locked by the caller). The child copies the reporter, location and people facts, gets its own tracking code and an
 * append-only history that points back to the parent. An open child for the same need is reused instead of duplicated.
 * The parent's version is left to the caller's own update.
 */
export async function splitRequestNeed(
  manager: EntityManager,
  persistence: RequestOperationsPersistenceService,
  parentId: string,
  need: SplitNeed,
  basis: SplitBasis,
): Promise<SplitResult | null> {
  const moveRelief = need === 'RELIEF';
  const existing = await manager.query(
    `SELECT id,tracking_code FROM assistance_request
      WHERE split_from_request_id=$1 AND status::text=ANY($2::text[]) AND (CASE WHEN $3::boolean THEN needs_relief_supplies ELSE needs_rescue END)
      ORDER BY received_at,id LIMIT 1`, [parentId, openStatuses, moveRelief],
  ) as Array<{ id: string; tracking_code: string }>;
  const dropMovedNeed = () => manager.query(
    `UPDATE assistance_request
        SET needs_relief_supplies=CASE WHEN $2::boolean THEN false ELSE needs_relief_supplies END,
            relief_items_text=CASE WHEN $2::boolean THEN NULL ELSE relief_items_text END,
            needs_rescue=CASE WHEN $2::boolean THEN needs_rescue ELSE false END,
            reporter_declared_danger=CASE WHEN $2::boolean THEN reporter_declared_danger ELSE false END
      WHERE id=$1 AND needs_rescue AND needs_relief_supplies`, [parentId, moveRelief],
  );
  if (existing[0]) {
    await dropMovedNeed();
    return null;
  }

  let child: { id: string; tracking_code: string; reporter_user_id: string | null } | undefined;
  for (let attempt = 0; attempt < 5 && !child; attempt++) {
    const rows = await manager.query(
      `INSERT INTO assistance_request
         (tracking_code,campaign_id,campaign_match_state,campaign_candidate_ids,incident_category_code,report_mode,reporter_user_id,
          reporter_name,reporter_contact_phone,source_ip_hash,description,review_lane,reporter_declared_danger,needs_rescue,
          needs_relief_supplies,relief_items_text,received_at,status,split_from_request_id)
       SELECT $2,p.campaign_id,p.campaign_match_state,p.campaign_candidate_ids,p.incident_category_code,p.report_mode,p.reporter_user_id,
              p.reporter_name,p.reporter_contact_phone,p.source_ip_hash,p.description,p.review_lane,
              CASE WHEN $3::boolean THEN false ELSE p.reporter_declared_danger END,NOT $3::boolean,$3::boolean,
              CASE WHEN $3::boolean THEN p.relief_items_text END,p.received_at,'VERIFIED',p.id
         FROM assistance_request p WHERE p.id=$1
       ON CONFLICT (tracking_code) DO NOTHING
       RETURNING id,tracking_code,reporter_user_id`,
      [parentId, generateTrackingCode(), moveRelief],
    ) as Array<{ id: string; tracking_code: string; reporter_user_id: string | null }>;
    child = rows[0];
  }
  if (!child) throw new AppError('INTERNAL_ERROR', { status: 500 });
  await manager.query(
    `INSERT INTO request_subject
       (request_id,people_affected,children_count,elderly_count,location,location_source,location_accuracy_m,location_captured_at,
        reporter_relationship,beneficiary_contact_phone,alternate_contact_name,alternate_contact_phone,information_source,
        last_known_situation_at,contactability,household_reference_note)
     SELECT $1,people_affected,children_count,elderly_count,location,location_source,location_accuracy_m,location_captured_at,
            reporter_relationship,beneficiary_contact_phone,alternate_contact_name,alternate_contact_phone,information_source,
            last_known_situation_at,contactability,household_reference_note
       FROM request_subject WHERE request_id=$2`, [child.id, parentId],
  );
  await dropMovedNeed();
  const [parent] = await manager.query('SELECT tracking_code FROM assistance_request WHERE id=$1', [parentId]) as Array<{ tracking_code: string }>;
  await persistence.insertEvent(manager, child.id, basis.reviewerUserId, 'REQUEST_SUBMITTED', 'REPORTER', null, 'SUBMITTED', null, {
    public_text_code: 'RECEIVED', split_from_request_id: parentId, split_from_tracking_code: parent?.tracking_code ?? null, split_need: need,
  });
  const reason = `Tách từ SOS ${parent?.tracking_code ?? ''} khi xác minh: ${moveRelief ? 'phần cứu trợ nhu yếu phẩm' : 'phần cứu hộ'} được xử lý riêng.`;
  const decisions = await manager.query(
    `INSERT INTO verification_decision (request_id,outcome,basis,reviewer_user_id,concurring_user_id,reason)
     VALUES ($1,'VERIFIED',$2,$3,$4,$5) RETURNING id`,
    [child.id, basis.basis, basis.reviewerUserId, basis.concurringUserId ?? null, reason],
  ) as Array<{ id: string }>;
  if (!decisions[0]) throw new AppError('INTERNAL_ERROR', { status: 500 });
  const verifiedEventId = await persistence.insertEvent(manager, child.id, basis.reviewerUserId, 'REQUEST_VERIFIED', 'REPORTER', 'SUBMITTED', 'VERIFIED', reason, {
    public_text_code: 'REQUEST_VERIFIED', basis: basis.basis, decision_id: decisions[0].id, split_from_request_id: parentId,
    source_refs: { request_ids: [parentId] }, concurring_user_id: basis.concurringUserId ?? null,
    approved_facts: await approvedFacts(manager, child.id),
  });
  await manager.query('UPDATE assistance_request SET verification_revision=$2 WHERE id=$1', [child.id, verifiedEventId]);
  await persistence.insertEvent(manager, parentId, basis.reviewerUserId, 'REQUEST_NEED_SPLIT', 'REPORTER', null, null, null, {
    public_text_code: 'REQUEST_NEED_SPLIT', split_request_id: child.id, split_tracking_code: child.tracking_code, split_need: need,
  });
  await enqueueAiAdvisory(manager, child.id);
  await persistence.notifyReporter(manager, child.reporter_user_id, child.id, 1, 'REQUEST_STATUS_CHANGED', 'REQUEST_NEED_SPLIT');
  return { id: child.id, tracking_code: child.tracking_code, need };
}

/** The relief or rescue child split from this SOS at verification, for command replays. */
export async function splitRequestView(manager: Pick<EntityManager, 'query'>, parentId: string): Promise<SplitResult | null> {
  const rows = await manager.query(
    `SELECT id,tracking_code,CASE WHEN needs_rescue THEN 'RESCUE' ELSE 'RELIEF' END AS need
       FROM assistance_request WHERE split_from_request_id=$1 ORDER BY received_at,id LIMIT 1`, [parentId],
  ) as SplitResult[];
  return rows[0] ?? null;
}

export interface SplitLink {
  id: string;
  tracking_code: string;
  status: string;
  need: SplitNeed;
}

/** The SOS this one was split from and the SOS split from it; both share the reporter, location and campaign. */
export async function splitLinks(
  queryable: Pick<EntityManager, 'query'>, requestId: string,
): Promise<{ split_from: SplitLink | null; split_requests: SplitLink[] }> {
  const rows = await queryable.query(
    `SELECT l.id,l.tracking_code,l.status::text AS status,CASE WHEN l.needs_rescue THEN 'RESCUE' ELSE 'RELIEF' END AS need,
            (l.id=r.split_from_request_id) AS is_parent
       FROM assistance_request r JOIN assistance_request l ON l.id=r.split_from_request_id OR l.split_from_request_id=r.id
      WHERE r.id=$1 ORDER BY l.received_at,l.id LIMIT 10`, [requestId],
  ) as Array<SplitLink & { is_parent: boolean }>;
  const view = ({ id, tracking_code, status, need }: SplitLink) => ({ id, tracking_code, status, need });
  const parent = rows.find((row) => row.is_parent);
  return { split_from: parent ? view(parent) : null, split_requests: rows.filter((row) => !row.is_parent).map(view) };
}
