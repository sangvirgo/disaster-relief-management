import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { enqueueAiAdvisory } from '../ai/ai-advisory-input';

export async function copyRequestBranch(
  manager: EntityManager, parentId: string, moveRelief: boolean, intake: boolean, generateCode: () => string,
) {
  let child: { id: string; tracking_code: string; reporter_user_id: string | null } | undefined;
  for (let attempt = 0; attempt < 5 && !child; attempt++) {
    const rows = await manager.query(
      `INSERT INTO assistance_request
         (tracking_code,campaign_id,campaign_match_state,campaign_candidate_ids,incident_category_code,report_mode,reporter_user_id,
          reporter_name,reporter_contact_phone,source_ip_hash,description,review_lane,reporter_declared_danger,needs_rescue,
          needs_relief_supplies,relief_items_text,received_at,status,split_from_request_id,dispatch_code)
       SELECT $2,p.campaign_id,p.campaign_match_state,p.campaign_candidate_ids,p.incident_category_code,p.report_mode,p.reporter_user_id,
              p.reporter_name,p.reporter_contact_phone,p.source_ip_hash,p.description,p.review_lane,
              CASE WHEN $3::boolean THEN false ELSE p.reporter_declared_danger END,NOT $3::boolean,$3::boolean,
              CASE WHEN $3::boolean THEN p.relief_items_text END,p.received_at,$4,p.id,CASE WHEN $5::boolean THEN p.tracking_code || '-2' END
         FROM assistance_request p WHERE p.id=$1
       ON CONFLICT (tracking_code) DO NOTHING
       RETURNING id,tracking_code,reporter_user_id`,
      [parentId, generateCode(), moveRelief, intake ? 'SUBMITTED' : 'VERIFIED', intake],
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
  return child;
}

/** A submission is one public report. Both work items must commit before it is acknowledged. */
export async function splitAtIntake(manager: EntityManager, parentId: string, generateCode: () => string) {
  const child = await copyRequestBranch(manager, parentId, true, true, generateCode);
  await manager.query(
    `UPDATE assistance_request SET dispatch_code=tracking_code || '-1', needs_relief_supplies=false,
            relief_items_text=NULL WHERE id=$1`, [parentId],
  );
  await manager.query(
    `INSERT INTO request_event (request_id, actor_user_id, event_type, visibility, to_status, payload)
     SELECT id,reporter_user_id,'REQUEST_SUBMITTED','REPORTER','SUBMITTED',
            jsonb_build_object('public_text_code','RECEIVED','review_lane',review_lane,'split_from_request_id',$2::uuid)
       FROM assistance_request WHERE id=$1`, [child.id, parentId],
  );
  await enqueueAiAdvisory(manager, child.id);
}
