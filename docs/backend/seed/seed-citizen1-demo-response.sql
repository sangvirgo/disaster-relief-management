-- Demo SOS owned by nguoidan1 for the 12-minute defense, in every state the demo needs. Synthetic records only.
-- Additive and idempotent. Existing requests are preserved, and missing rejection audit records are backfilled. Run after the central demo seed.
--
-- The tracking code is the note. Letters say what the SOS is for; read TEST_ACCOUNTS.md (section 3) before the demo.
--   GHEPDN0001-00004  Da Nang, TRIAGED floods within ~600 m: group A to MERGE into one route (0001 is the only P1, 0004 is a spare)
--   GHEPDP0001-00003  Da Nang east, TRIAGED floods within ~500 m: BACKUP merge group if group A fails
--   GHEPHN0001-00003  Ha Noi, TRIAGED floods within ~500 m: merge group for the APP team (not exercised end to end yet)
--   TRNGDN0001-00003  Da Nang, SUBMITTED: three reports of ONE incident, for the DUPLICATE demo (group A)
--   TRNGHN0001-00003  Ha Noi, SUBMITTED: three reports of one incident, BACKUP duplicate group
--   STEP000001-00008  one SOS per state: SUBMITTED, VERIFYING, VERIFIED, TRIAGED P2, TRIAGED P3 goods, RESOLVED, REJECTED, DUPLICATE
--   NHAPDN0001        Da Nang, SUBMITTED: private free-text incident for category correction
--   APPHN00001-00003  Ha Noi single SOS for the app team (leader accepts and walks it): two TRIAGED and one SUBMITTED
--   TACHDN0001-00002  Da Nang, SUBMITTED, rescue AND goods: verifying one SPLITS it into a rescue SOS and a child relief SOS
--   TACHHN0001        Ha Noi, SUBMITTED, rescue AND goods: BACKUP split case

CREATE TEMP TABLE c1_case (code text PRIMARY KEY, hub text, category text, status text, priority text, danger boolean,
  rescue boolean, goods boolean, people int, children int, elderly int, dlon float8, dlat float8, age_min int, note text) ON COMMIT DROP;

INSERT INTO c1_case VALUES
  -- group A (merge): hub DN offset (-0.050, +0.020)
  ('GHEPDN0001', 'DN', 'FLOOD', 'TRIAGED', 'P1', true,  true, false, 4, 1, 1, -0.0500, 0.0200, 14, 'Nước ngập quá ngực, cả nhà kẹt trên gác, có cụ già không tự đi được.'),
  ('GHEPDN0002', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 3, 0, 0, -0.0480, 0.0215, 15, 'Nước đang lên nhanh quanh nhà, cần xuồng đưa đi sơ tán.'),
  ('GHEPDN0003', 'DN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 2, 0, 1, -0.0525, 0.0185, 16, 'Nhà ngập tầng trệt, cần hỗ trợ di chuyển sang nơi cao hơn.'),
  ('GHEPDN0004', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 5, 2, 0, -0.0510, 0.0230, 17, 'Hẻm ngập sâu, năm người chưa ra được, cần xuồng.'),
  -- group B (backup merge): hub DN offset (-0.015, -0.005); it must sit on a street, a point near the east beach gave ROUTE_POINT_UNREACHABLE
  ('GHEPDP0001', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0,  -0.0150, -0.0050, 18, 'Nước dâng ven sông, cần đưa trẻ nhỏ ra khỏi nhà.'),
  ('GHEPDP0002', 'DN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 3, 0, 0,  -0.0130, -0.0035, 19, 'Nhà bị cô lập bởi nước, cần hỗ trợ sơ tán.'),
  ('GHEPDP0003', 'DN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 2, 0, 1,  -0.0165, -0.0065, 20, 'Người cao tuổi ở một mình, nước vào nhà.'),
  -- Ha Noi merge group (app team): hub HN offset (+0.0020, +0.0040)
  ('GHEPHN0001', 'HN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0,  0.0020, 0.0040, 12, 'Nước ngập sân, cần xuồng đưa người ra đường lớn.'),
  ('GHEPHN0002', 'HN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 3, 0, 1,  0.0045, 0.0055, 13, 'Ngõ ngập, người già khó di chuyển.'),
  ('GHEPHN0003', 'HN', 'FLOOD', 'TRIAGED', 'P3', false, true, false, 2, 0, 0,  0.0000, 0.0065, 14, 'Tầng trệt ngập, hai người cần hỗ trợ ra khỏi khu vực.'),
  -- duplicate group A (Da Nang): three reports of one incident within 200 m, same needs, similar text
  ('TRNGDN0001', 'DN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 5, 1, 0, -0.0300, -0.0250, 9, 'Gia đình kẹt trên mái nhà cạnh chợ, nước đang lên nhanh, cần xuồng.'),
  ('TRNGDN0002', 'DN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 5, 1, 0, -0.0296, -0.0253, 8, 'Gia đình kẹt trên mái nhà cạnh chợ, nước lên nhanh, xin xuồng cứu.'),
  ('TRNGDN0003', 'DN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 4, 1, 0, -0.0303, -0.0248, 7, 'Hàng xóm báo: có gia đình kẹt trên mái nhà cạnh chợ, nước đang lên.'),
  -- duplicate group B (Ha Noi, backup)
  ('TRNGHN0001', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 4, 0, 1, -0.0500, -0.0300, 9, 'Nhà ven đê bị nước tràn, bốn người kẹt trên tầng hai, cần xuồng.'),
  ('TRNGHN0002', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 4, 0, 1, -0.0496, -0.0303, 8, 'Nhà ven đê nước tràn vào, bốn người kẹt tầng hai, xin cứu hộ bằng xuồng.'),
  ('TRNGHN0003', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 3, 0, 1, -0.0503, -0.0298, 7, 'Hàng xóm báo: nhà ven đê bị ngập, có người kẹt trên tầng hai.'),
  -- one SOS per state
  ('STEP000001', 'HN', 'MEDICAL', 'SUBMITTED', NULL, false, true, false, 1, 0, 1,  0.0090, -0.0050, 5, 'Người cao tuổi khó thở, cần được sơ cứu và đưa đến trạm y tế.'),
  ('STEP000002', 'DN', 'TRAPPED', 'VERIFYING', NULL, false, true, false, 2, 0, 0,  0.0150, -0.0300, 25, 'Hai người kẹt trong nhà do nước ngập cổng.'),
  ('STEP000003', 'DN', 'FLOOD', 'VERIFIED', NULL, false, true, false, 3, 0, 0,  0.0200, -0.0350, 30, 'Nước ngập tầng trệt, ba người ở trên gác.'),
  -- STEP000004 and ST1 stay on land near Da Nang Station; the older northern offsets landed in the bay.
  ('STEP000004', 'DN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0, -0.0020, 0.0300, 22, 'Nước dâng cao quanh nhà, cần xuồng đón gia đình.'),
  ('STEP000005', 'DN', 'SUPPLY_SHORTAGE', 'TRIAGED', 'P3', false, false, true, 6, 2, 0,  0.0100, 0.0480, 24, 'Nước đã rút nhưng hết gạo và nước uống cho sáu người.'),
  ('STEP000006', 'DN', 'MEDICAL', 'RESOLVED', 'P3', false, true, false, 1, 0, 0,  0.0400, -0.0100, 600, 'Người bị thương nhẹ cần sơ cứu; đội đã đưa đến trạm y tế.'),
  ('STEP000007', 'DN', 'OTHER', 'REJECTED', NULL, false, true, false, 1, 0, 0, 0.0450, -0.0150, 400, 'Nội dung thử nghiệm, không có sự cố.'),
  ('STEP000008', 'DN', 'MEDICAL', 'DUPLICATE', NULL, false, true, false, 1, 0, 0, 0.0402, -0.0102, 590, 'Báo lại sự việc người bị thương nhẹ ở cùng địa chỉ.'),
  -- Ha Noi singles for the app team
  ('APPHN00001', 'HN', 'FLOOD', 'TRIAGED', 'P2', false, true, false, 4, 1, 0, -0.0030, 0.0020, 10, 'Nước ngập nhà, cần xuồng đưa gia đình ra điểm an toàn.'),
  ('APPHN00002', 'HN', 'TRAPPED', 'TRIAGED', 'P2', false, true, false, 2, 0, 1, -0.0060, -0.0010, 11, 'Hai người kẹt trên gác, nước chưa rút.'),
  ('APPHN00003', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, false, 3, 0, 0, 0.0070, 0.0030, 4, 'Nước vào nhà, ba người cần hỗ trợ sơ tán.'),
  ('NHAPDN0001', 'DN', 'OTHER', 'SUBMITTED', NULL, false, true, false, 2, 0, 0, -0.0080, 0.0120, 5, 'Cây lớn chắn cửa, hai người trong nhà không thể ra ngoài.'),
  -- split demo (2026-12-15): both needs ticked; verification keeps the rescue here and opens a verified child relief SOS.
  -- Kept more than 1 km from every other open FLOOD/TRAPPED fixture so no duplicate warning appears; points sit on streets.
  ('TACHDN0001', 'DN', 'FLOOD', 'SUBMITTED', NULL, true, true, true, 4, 1, 1, 0.0260, 0.0060, 6, 'Nước ngập ngang ngực và vẫn lên, cụ ông 78 tuổi không tự đi được, cần xuồng đưa cả nhà ra. Nhà đã hết nước uống và sữa cho bé.'),
  ('TACHDN0002', 'DN', 'TRAPPED', 'SUBMITTED', NULL, false, true, true, 3, 0, 1, 0.0280, 0.0020, 7, 'Ba người kẹt trên gác vì nước chảy xiết ngoài cửa; đã hết gạo và nước sạch.'),
  ('TACHHN0001', 'HN', 'FLOOD', 'SUBMITTED', NULL, false, true, true, 4, 2, 0, -0.0150, 0.0100, 6, 'Nước tràn vào nhà rất nhanh, hai bé nhỏ cần được đưa ra ngoài; cả nhà cũng cần nước uống và mì gói.');

CREATE TEMP TABLE c1_sos ON COMMIT DROP AS
SELECT c.*,
       CASE c.hub WHEN 'DN' THEN '00000000-0000-4000-8000-0000000000c4'::uuid ELSE '00000000-0000-4000-8000-0000000000c1'::uuid END AS campaign_id,
       CASE c.hub WHEN 'DN' THEN 108.2120 ELSE 105.8500 END + c.dlon AS lon,
       CASE c.hub WHEN 'DN' THEN 16.0420 ELSE 21.0340 END + c.dlat AS lat,
       md5('c48-nguoidan1-request-' || c.code) AS request_hex,
       md5('c48-nguoidan1-submitted-' || c.code) AS submitted_hex,
       md5('c48-nguoidan1-started-' || c.code) AS started_hex,
       md5('c48-nguoidan1-verified-' || c.code) AS verified_hex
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
  reporter_name, reporter_contact_phone, description, reported_incident, status, priority, priority_basis, reporter_declared_danger, needs_rescue,
  needs_relief_supplies, verifying_since, canonical_request_id, work_cycle, attribution_locked_at, resolved_at, received_at, version)
SELECT s.request_id, s.code, s.campaign_id, 'MANUAL', s.category, 'SELF', '00000000-0000-4000-8000-00000000010f',
       'Người dân 1', '0900000001', s.note, CASE WHEN s.code = 'NHAPDN0001' THEN 'Cây đổ chắn lối ra' END,
       s.status::request_status, s.priority,
       CASE WHEN s.priority IS NOT NULL THEN 'COMPLETE' END, s.danger, s.rescue, s.goods,
       CASE WHEN s.status = 'VERIFYING' THEN now() - make_interval(mins => GREATEST(s.age_min - 2, 1)) END,
       -- ST0008 duplicates ST0006 (same campaign); the id repeats the derivation above.
       CASE WHEN s.status = 'DUPLICATE' THEN overlay(overlay(md5('c48-nguoidan1-request-STEP000006') placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid END,
       1,
       CASE WHEN s.status = 'RESOLVED' THEN now() - interval '9 hours' END,
       CASE WHEN s.status = 'RESOLVED' THEN now() - interval '8 hours' END,
       now() - make_interval(mins => s.age_min),
       CASE s.status WHEN 'SUBMITTED' THEN 1 WHEN 'VERIFYING' THEN 2 WHEN 'VERIFIED' THEN 3 WHEN 'TRIAGED' THEN 4
                     WHEN 'RESOLVED' THEN 8 ELSE 2 END
  FROM c1_sos s;
-- The goods the split demo moves to the child relief SOS.
UPDATE assistance_request r SET relief_items_text = CASE s.code
         WHEN 'TACHDN0001' THEN 'Nước uống, sữa cho trẻ nhỏ'
         WHEN 'TACHDN0002' THEN 'Gạo, nước sạch'
         ELSE 'Nước uống, mì gói' END
  FROM c1_sos s WHERE r.id = s.request_id AND s.code LIKE 'TACH%';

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

-- Match the deterministic fixture ID even on an additive reseed, without changing request state.
CREATE TEMP TABLE c1_rejection ON COMMIT DROP AS
SELECT r.id AS request_id,
       '00000000-0000-4000-8000-000000000102'::uuid AS reviewer_id,
       'Báo cáo thử nghiệm, không có sự cố thực tế.'::text AS reason,
       r.received_at + interval '1 minute' AS decided_at,
       overlay(overlay(md5('c48-nguoidan1-rejection-decision-' || s.code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS decision_id,
       overlay(overlay(md5('c48-nguoidan1-rejection-event-' || s.code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS event_id
  FROM c1_case s JOIN assistance_request r
    ON r.tracking_code = s.code AND r.id =
      overlay(overlay(md5('c48-nguoidan1-request-' || s.code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid
 WHERE s.code = 'STEP000007' AND r.status = 'REJECTED';

INSERT INTO verification_decision (id, request_id, outcome, reviewer_user_id, reason, reason_kind, decided_at)
SELECT decision_id, request_id, 'REJECTED', reviewer_id, reason, 'CLEARLY_INVALID', decided_at
  FROM c1_rejection s
 WHERE NOT EXISTS (SELECT 1 FROM verification_decision d WHERE d.request_id = s.request_id AND d.outcome = 'REJECTED')
ON CONFLICT (id) DO NOTHING;

INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, from_status, to_status, reason, payload, occurred_at)
SELECT s.event_id, s.request_id, d.reviewer_user_id, 'REQUEST_REJECTED', 'REPORTER', 'SUBMITTED', 'REJECTED', d.reason,
       jsonb_build_object('public_text_code', 'REQUEST_REJECTED', 'decision_id', d.id, 'reason_kind', d.reason_kind, 'seed_fixture', true),
       d.decided_at
  FROM c1_rejection s
 CROSS JOIN LATERAL (
   SELECT id, reviewer_user_id, reason, reason_kind, decided_at FROM verification_decision
    WHERE request_id = s.request_id AND outcome = 'REJECTED' ORDER BY decided_at DESC, id DESC LIMIT 1
 ) d
 WHERE NOT EXISTS (SELECT 1 FROM request_event e WHERE e.request_id = s.request_id AND e.event_type = 'REQUEST_REJECTED')
ON CONFLICT (id) DO NOTHING;

-- ---------- backup teams around every SOS group (names carry the group code) ----------
-- Each group has rescue-capable teams within about 1 km, saved just now. GA1, GA2 and ST1 are outside teams; the rest are app teams
-- with their own leader account. Da Nang also keeps the five central app teams and Quan doi; Ha Noi also keeps the app teams (Bac) of the expansion seed.
CREATE TEMP TABLE c1_team (name text PRIMARY KEY, hub text, dlon float8, dlat float8) ON COMMIT DROP;
INSERT INTO c1_team VALUES
  ('Đội dự phòng GA1', 'DN', -0.0470,  0.0190), ('Đội dự phòng GA2', 'DN', -0.0530,  0.0225),
  ('Đội dự phòng GB1', 'DN', -0.0140, -0.0045),
  ('Đội dự phòng ST1', 'DN',  0.0000,  0.0290),
  ('Đội dự phòng GH1', 'HN',  0.0030,  0.0050), ('Đội dự phòng GH2', 'HN',  0.0010,  0.0030),
  ('Đội dự phòng HN1', 'HN', -0.0040,  0.0020), ('Đội dự phòng HN2', 'HN',  0.0080,  0.0030);

CREATE TEMP TABLE c1_team_fixture ON COMMIT DROP AS
SELECT t.name, overlay(overlay(md5('c48-nguoidan1-team-' || t.name) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS team_id,
       CASE t.hub WHEN 'DN' THEN 108.2120 ELSE 105.8500 END + t.dlon AS lon,
       CASE t.hub WHEN 'DN' THEN 16.0420 ELSE 21.0340 END + t.dlat AS lat
  FROM c1_team t;

-- Council demo: only GA1, GA2 (mission history refers to them) and ST1 (quick external dispatch of STEP000004) stay outside teams; the rest are in-system app teams.
INSERT INTO rescue_team (id, name, team_kind, reporting_mode, external_contact_note, availability)
SELECT team_id, name, CASE WHEN name IN ('Đội dự phòng GA1', 'Đội dự phòng GA2', 'Đội dự phòng ST1') THEN 'GOVERNMENT' ELSE 'VOLUNTEER' END,
       CASE WHEN name IN ('Đội dự phòng GA1', 'Đội dự phòng GA2', 'Đội dự phòng ST1') THEN 'COORDINATOR' ELSE 'APP' END,
       CASE WHEN name IN ('Đội dự phòng GA1', 'Đội dự phòng GA2', 'Đội dự phòng ST1') THEN 'Liên hệ qua trực ban (đội dự phòng giả lập).' END, 'AVAILABLE'
  FROM c1_team_fixture ON CONFLICT (id) DO NOTHING;
INSERT INTO team_member (team_id, user_id, member_role, leader_phone)
SELECT team_id, overlay(overlay(md5('c48-nguoidan1-leader-' || name) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid, 'LEADER',
       '0900097' || lpad(((hashtext(name) & 2147483647) % 1000)::text, 3, '0')
  FROM c1_team_fixture WHERE name NOT IN ('Đội dự phòng GA1', 'Đội dự phòng GA2', 'Đội dự phòng ST1')
ON CONFLICT DO NOTHING;
INSERT INTO team_skill (team_id, skill_code)
SELECT team_id, skill FROM c1_team_fixture CROSS JOIN (VALUES ('BOAT'), ('FIRST_AID'), ('CLIMBING')) AS s(skill) ON CONFLICT DO NOTHING;
INSERT INTO team_position (team_id, location, captured_at, source, set_by_user_id)
SELECT team_id, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, now(),
       CASE WHEN name IN ('Đội dự phòng GA1', 'Đội dự phòng GA2', 'Đội dự phòng ST1') THEN 'COORDINATOR_REPORTED' ELSE 'MANUAL_PIN' END,
       CASE WHEN name IN ('Đội dự phòng GA1', 'Đội dự phòng GA2', 'Đội dự phòng ST1') THEN '00000000-0000-4000-8000-000000000102'::uuid
            ELSE overlay(overlay(md5('c48-nguoidan1-leader-' || name) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid END
  FROM c1_team_fixture
ON CONFLICT (team_id) DO UPDATE SET captured_at = EXCLUDED.captured_at;
