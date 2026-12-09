-- Demo SOS owned by citizen1 for the 12-minute defense, in every state the demo needs. Synthetic records only.
-- Additive and idempotent (rows whose tracking code already exists are skipped). Run after the central demo seed.
--
-- The tracking code is the note. Letters say what the SOS is for; read DEMO_SOS_CITIZEN1.md before the demo.
--   C48GA0001-0004  Da Nang, TRIAGED floods within ~600 m: group A to MERGE into one route (0001 is the only P1, 0004 is a spare)
--   C48GB0001-0003  Da Nang east, TRIAGED floods within ~500 m: BACKUP merge group if group A fails
--   C48GH0001-0003  Ha Noi, TRIAGED floods within ~500 m: merge group for the APP team (not exercised end to end yet)
--   C48TA0001-0003  Da Nang, SUBMITTED: three reports of ONE incident, for the DUPLICATE demo (group A)
--   C48TB0001-0003  Ha Noi, SUBMITTED: three reports of one incident, BACKUP duplicate group
--   C48ST0001-0008  one SOS per state: SUBMITTED, VERIFYING, VERIFIED, TRIAGED P2, TRIAGED P3 goods, RESOLVED, REJECTED, DUPLICATE
--   C48HN0001-0003  Ha Noi single SOS for the app team (leader accepts and walks it): two TRIAGED and one SUBMITTED

CREATE TEMP TABLE c1_case (code text PRIMARY KEY, hub text, category text, status text, priority text, danger boolean,
  rescue boolean, goods boolean, people int, children int, elderly int, dlon float8, dlat float8, age_min int, note text) ON COMMIT DROP;

INSERT INTO c1_case VALUES
  -- group A (merge): hub DN offset (-0.050, +0.020)
  ('C48GA0001', 'DN', 'FLOOD', 'TRIAGED', 'P1', true,  true, false, 4, 1, 1, -0.0500, 0.0200, 14, 'Nước ngập quá ngực, cả nhà kẹt trên gác, có cụ già không tự đi được.'),
  ('C48GA0002', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 3, 0, 0, -0.0480, 0.0215, 15, 'Nước đang lên nhanh quanh nhà, cần xuồng đưa đi sơ tán.'),
  ('C48GA0003', 'DN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 2, 0, 1, -0.0525, 0.0185, 16, 'Nhà ngập tầng trệt, cần hỗ trợ di chuyển sang nơi cao hơn.'),
  ('C48GA0004', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 5, 2, 0, -0.0510, 0.0230, 17, 'Hẻm ngập sâu, năm người chưa ra được, cần xuồng.'),
  -- group B (backup merge): hub DN offset (+0.030, +0.010)
  ('C48GB0001', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0,  0.0300, 0.0100, 18, 'Nước dâng ven sông, cần đưa trẻ nhỏ ra khỏi nhà.'),
  ('C48GB0002', 'DN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 3, 0, 0,  0.0320, 0.0115, 19, 'Nhà bị cô lập bởi nước, cần hỗ trợ sơ tán.'),
  ('C48GB0003', 'DN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 2, 0, 1,  0.0285, 0.0085, 20, 'Người cao tuổi ở một mình, nước vào nhà.'),
  -- Ha Noi merge group (app team): hub HN offset (+0.0020, +0.0040)
  ('C48GH0001', 'HN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0,  0.0020, 0.0040, 12, 'Nước ngập sân, cần xuồng đưa người ra đường lớn.'),
  ('C48GH0002', 'HN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 3, 0, 1,  0.0045, 0.0055, 13, 'Ngõ ngập, người già khó di chuyển.'),
  ('C48GH0003', 'HN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 2, 0, 0,  0.0000, 0.0065, 14, 'Tầng trệt ngập, hai người cần hỗ trợ ra khỏi khu vực.'),
  -- duplicate group A (Da Nang): three reports of one incident within 200 m, same needs, similar text
  ('C48TA0001', 'DN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 5, 1, 0, -0.0300, -0.0250, 9, 'Gia đình kẹt trên mái nhà cạnh chợ, nước đang lên nhanh, cần xuồng.'),
  ('C48TA0002', 'DN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 5, 1, 0, -0.0296, -0.0253, 8, 'Gia đình kẹt trên mái nhà cạnh chợ, nước lên nhanh, xin xuồng cứu.'),
  ('C48TA0003', 'DN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 4, 1, 0, -0.0303, -0.0248, 7, 'Hàng xóm báo: có gia đình kẹt trên mái nhà cạnh chợ, nước đang lên.'),
  -- duplicate group B (Ha Noi, backup)
  ('C48TB0001', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 4, 0, 1, -0.0500, -0.0300, 9, 'Nhà ven đê bị nước tràn, bốn người kẹt trên tầng hai, cần xuồng.'),
  ('C48TB0002', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 4, 0, 1, -0.0496, -0.0303, 8, 'Nhà ven đê nước tràn vào, bốn người kẹt tầng hai, xin cứu hộ bằng xuồng.'),
  ('C48TB0003', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 3, 0, 1, -0.0503, -0.0298, 7, 'Hàng xóm báo: nhà ven đê bị ngập, có người kẹt trên tầng hai.'),
  -- one SOS per state
  ('C48ST0001', 'HN', 'MEDICAL', 'SUBMITTED', NULL, false, true, false, 1, 0, 1,  0.0090, -0.0050, 5, 'Người cao tuổi khó thở, cần được sơ cứu và đưa đến trạm y tế.'),
  ('C48ST0002', 'DN', 'TRAPPED', 'VERIFYING', NULL, false, true, false, 2, 0, 0,  0.0150, -0.0300, 25, 'Hai người kẹt trong nhà do nước ngập cổng.'),
  ('C48ST0003', 'DN', 'FLOOD', 'VERIFIED', NULL, false, true, false, 3, 0, 0,  0.0200, -0.0350, 30, 'Nước ngập tầng trệt, ba người ở trên gác.'),
  ('C48ST0004', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0, -0.0100, 0.0450, 22, 'Nước dâng cao quanh nhà, cần xuồng đón gia đình.'),
  ('C48ST0005', 'DN', 'SUPPLY_SHORTAGE', 'TRIAGED', 'P3', false, false, true, 6, 2, 0,  0.0100, 0.0480, 24, 'Nước đã rút nhưng hết gạo và nước uống cho sáu người.'),
  ('C48ST0006', 'DN', 'MEDICAL', 'RESOLVED', 'P3', false, true, false, 1, 0, 0,  0.0400, -0.0100, 600, 'Người bị thương nhẹ cần sơ cứu; đội đã đưa đến trạm y tế.'),
  ('C48ST0007', 'DN', 'OTHER', 'REJECTED', NULL, false, false, false, 1, 0, 0, 0.0450, -0.0150, 400, 'Nội dung thử nghiệm, không có sự cố.'),
  ('C48ST0008', 'DN', 'MEDICAL', 'DUPLICATE', NULL, false, true, false, 1, 0, 0, 0.0402, -0.0102, 590, 'Báo lại sự việc người bị thương nhẹ ở cùng địa chỉ.'),
  -- Ha Noi singles for the app team
  ('C48HN0001', 'HN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0, -0.0030, 0.0020, 10, 'Nước ngập nhà, cần xuồng đưa gia đình ra điểm an toàn.'),
  ('C48HN0002', 'HN', 'TRAPPED', 'TRIAGED', 'P2', false, true, false, 2, 0, 1, -0.0060, -0.0010, 11, 'Hai người kẹt trên gác, nước chưa rút.'),
  ('C48HN0003', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 3, 0, 0, 0.0070, 0.0030, 4, 'Nước vào nhà, ba người cần hỗ trợ sơ tán.');

CREATE TEMP TABLE c1_sos ON COMMIT DROP AS
SELECT c.*,
       CASE c.hub WHEN 'DN' THEN '00000000-0000-4000-8000-0000000000c4'::uuid ELSE '00000000-0000-4000-8000-0000000000c1'::uuid END AS campaign_id,
       CASE c.hub WHEN 'DN' THEN 108.2120 ELSE 105.8500 END + c.dlon AS lon,
       CASE c.hub WHEN 'DN' THEN 16.0420 ELSE 21.0340 END + c.dlat AS lat,
       md5('c48-citizen1-request-' || c.code) AS request_hex,
       md5('c48-citizen1-submitted-' || c.code) AS submitted_hex,
       md5('c48-citizen1-started-' || c.code) AS started_hex,
       md5('c48-citizen1-verified-' || c.code) AS verified_hex
  FROM c1_case c;
-- Valid RFC version and variant bits, which the API requires of identifiers.
ALTER TABLE c1_sos ADD COLUMN request_id uuid, ADD COLUMN submitted_id uuid, ADD COLUMN started_id uuid, ADD COLUMN verified_id uuid;
UPDATE c1_sos SET
  request_id = overlay(overlay(request_hex placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
  submitted_id = overlay(overlay(submitted_hex placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
  started_id = overlay(overlay(started_hex placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
  verified_id = overlay(overlay(verified_hex placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid;
-- Only newly inserted requests get subjects, events and verification pointers.
DELETE FROM c1_sos s USING assistance_request r WHERE r.id = s.request_id OR r.tracking_code = s.code;

INSERT INTO assistance_request (id, tracking_code, campaign_id, campaign_match_state, incident_category_code, report_mode, reporter_user_id,
  reporter_name, reporter_contact_phone, description, status, priority, priority_basis, reporter_declared_danger, needs_rescue,
  needs_relief_supplies, verifying_since, canonical_request_id, work_cycle, attribution_locked_at, resolved_at, received_at, version)
SELECT s.request_id, s.code, s.campaign_id, 'MANUAL', s.category, 'SELF', '00000000-0000-4000-8000-00000000010f',
       'Người dân 1', '0900000001', s.note, s.status::request_status, s.priority,
       CASE WHEN s.priority IS NOT NULL THEN 'COMPLETE' END, s.danger, s.rescue, s.goods,
       CASE WHEN s.status = 'VERIFYING' THEN now() - make_interval(mins => GREATEST(s.age_min - 2, 1)) END,
       -- ST0008 duplicates ST0006 (same campaign); the id repeats the derivation above.
       CASE WHEN s.status = 'DUPLICATE' THEN overlay(overlay(md5('c48-citizen1-request-C48ST0006') placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid END,
       CASE WHEN s.status = 'RESOLVED' THEN 1 END,
       CASE WHEN s.status = 'RESOLVED' THEN now() - interval '9 hours' END,
       CASE WHEN s.status = 'RESOLVED' THEN now() - interval '8 hours' END,
       now() - make_interval(mins => s.age_min),
       CASE s.status WHEN 'SUBMITTED' THEN 1 WHEN 'VERIFYING' THEN 2 WHEN 'VERIFIED' THEN 3 WHEN 'TRIAGED' THEN 4
                     WHEN 'RESOLVED' THEN 8 ELSE 2 END
  FROM c1_sos s;

INSERT INTO request_subject (request_id, people_affected, children_count, elderly_count, location, location_source, contactability)
SELECT request_id, people, children, elderly, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 'MANUAL_PIN', 'REACHABLE' FROM c1_sos;

INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, from_status, to_status, payload, occurred_at)
SELECT s.submitted_id, s.request_id, '00000000-0000-4000-8000-00000000010f', 'REQUEST_SUBMITTED', 'REPORTER', NULL, 'SUBMITTED',
       jsonb_build_object('public_text_code', 'RECEIVED', 'seed_fixture', true), r.received_at
  FROM c1_sos s JOIN assistance_request r ON r.id = s.request_id;

INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, from_status, to_status, payload, occurred_at)
SELECT s.started_id, s.request_id, '00000000-0000-4000-8000-000000000102', 'VERIFICATION_STARTED', 'REPORTER', 'SUBMITTED', 'VERIFYING',
       jsonb_build_object('public_text_code', 'VERIFYING', 'seed_fixture', true), r.verifying_since
  FROM c1_sos s JOIN assistance_request r ON r.id = s.request_id
 WHERE s.status = 'VERIFYING';

-- Verified and triaged requests carry the verification snapshot the dispatch and triage commands read.
INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, from_status, to_status, payload, occurred_at)
SELECT s.verified_id, s.request_id, '00000000-0000-4000-8000-000000000102', 'REQUEST_VERIFIED', 'REPORTER', 'VERIFYING', 'VERIFIED',
       jsonb_build_object('public_text_code', 'REQUEST_VERIFIED', 'basis', 'CONTACT_CONFIRMED', 'approved_facts', jsonb_build_object(
         'report_mode', r.report_mode, 'incident_category_code', r.incident_category_code, 'description', r.description,
         'reporter_name', r.reporter_name, 'reporter_contact_phone', r.reporter_contact_phone,
         'reporter_declared_danger', r.reporter_declared_danger,
         'needs_rescue', r.needs_rescue, 'needs_relief_supplies', r.needs_relief_supplies, 'campaign_id', r.campaign_id,
         'people_affected', s.people, 'location', jsonb_build_object('type', 'Point', 'coordinates', jsonb_build_array(s.lon, s.lat),
         'source', 'MANUAL_PIN'))),
       r.received_at + interval '1 minute'
  FROM c1_sos s JOIN assistance_request r ON r.id = s.request_id
 WHERE s.status IN ('VERIFIED', 'TRIAGED', 'RESOLVED');

INSERT INTO verification_decision (id, request_id, outcome, basis, reviewer_user_id, decided_at)
SELECT s.verified_id, s.request_id, 'VERIFIED', 'CONTACT_CONFIRMED', '00000000-0000-4000-8000-000000000102', now()
  FROM c1_sos s WHERE s.status IN ('VERIFIED', 'TRIAGED', 'RESOLVED');

UPDATE assistance_request r SET verification_revision = s.verified_id
  FROM c1_sos s WHERE r.id = s.request_id AND s.status IN ('VERIFIED', 'TRIAGED', 'RESOLVED');
