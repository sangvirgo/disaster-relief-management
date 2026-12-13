import { pendingSupplySql } from '../missions/pending-supply';
/**
 * Requests whose completed mission (or completed routed SOS stop) can close automatically.
 *
 * Parameters: $1 keyset cursor (exclusive, null for the first page), $2 exact request id (null for a scan),
 * $3 page size. The same guards serve the post-commit trigger and the recovery scan.
 */
export const automaticCandidatesSql = `SELECT r.id,r.status,r.version,r.work_cycle,r.campaign_id,r.reporter_user_id,r.logistics_admitted_at,r.needs_relief_supplies,
                r.relief_items_text,approved.payload->'approved_facts'->>'description' AS approved_description,
                completed.coordinator_user_id,
                CASE WHEN completed.is_routed THEN completed.id END AS routed_mission_id,
                anchor.campaign_id AS route_campaign_id,
                completed.is_routed AND (
                  COALESCE(source.route_plan->'supply_plan' <> 'null'::jsonb,false) OR EXISTS (
                    SELECT 1 FROM mission_route_revision initial WHERE initial.mission_id=completed.id
                      AND initial.revision=1 AND initial.plan->'supply_plan' <> 'null'::jsonb
                  )
                ) AS route_has_supply
           FROM assistance_request r
           JOIN LATERAL (
             SELECT m.id,m.coordinator_user_id,m.is_routed
               FROM mission_request_projection m
              WHERE m.request_id=r.id AND m.work_cycle=r.work_cycle AND m.status='COMPLETED'
                AND (m.is_routed OR m.mission_kind <> 'DELIVERY')
              ORDER BY m.is_routed DESC,m.created_at DESC,m.id DESC LIMIT 1
           ) completed ON TRUE
           JOIN mission source ON source.id=completed.id
           JOIN assistance_request anchor ON anchor.id=source.request_id
           LEFT JOIN request_event approved ON approved.id=r.verification_revision AND approved.request_id=r.id
          WHERE r.status='TRIAGED' AND ($1::uuid IS NULL OR r.id>$1::uuid)
            AND ($2::uuid IS NULL OR r.id=$2::uuid)
            AND NOT ${pendingSupplySql}
            AND NOT EXISTS (
              SELECT 1 FROM mission_request_projection active
               WHERE active.request_id=r.id AND active.work_cycle=r.work_cycle
                 AND active.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')
            )
            AND NOT EXISTS (
              SELECT 1 FROM resolution_intent aborted WHERE aborted.request_id=r.id AND aborted.work_cycle=r.work_cycle
               AND aborted.kind='RESOLUTION' AND aborted.state='ABORTED'
            )
          ORDER BY r.id LIMIT $3`;
