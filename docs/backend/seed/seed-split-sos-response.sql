-- Intake split for a few seeded SOS that ask for both rescue and goods (2026-12-19). Synthetic records only.
-- Since d2f1892 a public report with both needs is split when it is submitted (request-branch.ts splitAtIntake): the original
-- keeps the rescue part with dispatch code <tracking>-1, and a child SOS with its own tracking code carries the goods with
-- dispatch code <tracking>-2 and split_from_request_id pointing back. This file does the same for the fixtures below, so the
-- demo shows split pairs. Additive and idempotent: a parent is split only while it still has both needs, no dispatch code and
-- no child. Runs after the central and nguoidan1 demo seeds and before seed-ai-samples-response.sql (which then adds sample
-- advice for the children). TACHDN0001 and TACHDN0002 stay unsplit for the "split on verification" demo (TEST_ACCOUNTS.md B2).

CREATE TEMP TABLE split_fixture (tracking_code text PRIMARY KEY, relief_items text) ON COMMIT DROP;
INSERT INTO split_fixture VALUES
  ('DANANG0008', 'Nước uống'),
  ('QBNH000008', 'Nước uống'),
  ('HATNH00008', 'Nước uống'),
  ('QNGA000008', 'Nước uống'),
  ('QNHN000008', 'Nước uống'),
  ('HVE0000008', 'Nước uống'),
  ('TACHHN0001', NULL);

CREATE TEMP TABLE split_pair ON COMMIT DROP AS
SELECT p.id AS parent_id, p.tracking_code AS parent_code, p.reporter_user_id, f.relief_items,
       -- The child code keeps the parent's prefix so the demo prefix filters (AI samples, TEST_ACCOUNTS.md) still apply.
       p.tracking_code || 'CT' AS child_code,
       overlay(overlay(md5('c48-split-child-' || p.tracking_code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS child_id,
       overlay(overlay(md5('c48-split-event-' || p.tracking_code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS event_id
  FROM split_fixture f
  JOIN assistance_request p ON p.tracking_code = f.tracking_code
 WHERE p.needs_rescue AND p.needs_relief_supplies AND p.dispatch_code IS NULL
   AND p.status IN ('SUBMITTED', 'VERIFYING') AND p.split_from_request_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM assistance_request c WHERE c.split_from_request_id = p.id)
   AND NOT EXISTS (SELECT 1 FROM assistance_request c WHERE c.id = overlay(overlay(md5('c48-split-child-' || p.tracking_code)
                     placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid OR c.tracking_code = p.tracking_code || 'CT');

-- Same columns as copyRequestBranch(intake = true): the child carries only the goods and never the declared danger.
INSERT INTO assistance_request
  (id, tracking_code, campaign_id, campaign_match_state, campaign_candidate_ids, incident_category_code, report_mode, reporter_user_id,
   reporter_name, reporter_contact_phone, source_ip_hash, description, review_lane, reporter_declared_danger, needs_rescue,
   needs_relief_supplies, relief_items_text, received_at, status, split_from_request_id, dispatch_code)
SELECT s.child_id, s.child_code, p.campaign_id, p.campaign_match_state, p.campaign_candidate_ids, p.incident_category_code, p.report_mode,
       p.reporter_user_id, p.reporter_name, p.reporter_contact_phone, p.source_ip_hash, p.description, p.review_lane, false, false,
       true, coalesce(p.relief_items_text, s.relief_items), p.received_at, 'SUBMITTED', p.id, p.tracking_code || '-2'
  FROM split_pair s JOIN assistance_request p ON p.id = s.parent_id;

INSERT INTO request_subject
  (request_id, people_affected, children_count, elderly_count, location, location_source, location_accuracy_m, location_captured_at,
   reporter_relationship, beneficiary_contact_phone, alternate_contact_name, alternate_contact_phone, information_source,
   last_known_situation_at, contactability, household_reference_note)
SELECT s.child_id, rs.people_affected, rs.children_count, rs.elderly_count, rs.location, rs.location_source, rs.location_accuracy_m,
       rs.location_captured_at, rs.reporter_relationship, rs.beneficiary_contact_phone, rs.alternate_contact_name,
       rs.alternate_contact_phone, rs.information_source, rs.last_known_situation_at, rs.contactability, rs.household_reference_note
  FROM split_pair s JOIN request_subject rs ON rs.request_id = s.parent_id;

-- The original keeps the rescue part.
UPDATE assistance_request p
   SET dispatch_code = p.tracking_code || '-1', needs_relief_supplies = false, relief_items_text = NULL
  FROM split_pair s WHERE p.id = s.parent_id;

INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, to_status, payload, occurred_at)
SELECT s.event_id, s.child_id, s.reporter_user_id, 'REQUEST_SUBMITTED', 'REPORTER', 'SUBMITTED',
       jsonb_build_object('public_text_code', 'RECEIVED', 'review_lane', c.review_lane, 'split_from_request_id', s.parent_id,
                          'seed_fixture', true),
       c.received_at
  FROM split_pair s JOIN assistance_request c ON c.id = s.child_id;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM assistance_request p JOIN split_fixture f ON f.tracking_code = p.tracking_code
              WHERE p.dispatch_code IS NOT NULL AND (p.needs_relief_supplies OR NOT EXISTS (
                SELECT 1 FROM assistance_request c WHERE c.split_from_request_id = p.id AND c.dispatch_code = p.tracking_code || '-2'
                   AND c.needs_relief_supplies AND NOT c.needs_rescue)))
  THEN RAISE EXCEPTION 'Seeded intake split is incomplete'; END IF;
END $$;
