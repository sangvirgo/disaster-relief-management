-- Demo only: finished work history for some teams, so team pages and reports show missions that succeeded and failed.
-- 12 closed SOS (codes HSCV000001-12) owned by nguoidan1, spread over the last 1-5 days. A failed attempt is followed by a second
-- team that completes the SOS, like a real reassignment. Additive and idempotent (skipped when the tracking code already exists).
-- Teams are found by name, so a leg whose team does not exist is simply skipped.

CREATE TEMP TABLE th_case (code text PRIMARY KEY, hub text, category text, age_h int, people int, note text) ON COMMIT DROP;
INSERT INTO th_case VALUES
  ('HSCV000001', 'DN', 'FLOOD',   110, 4, 'Nước ngập nhà, cả gia đình cần xuồng ra điểm an toàn.'),
  ('HSCV000002', 'DN', 'FLOOD',   100, 3, 'Nước dâng nhanh quanh nhà, cần đưa người già đi sơ tán.'),
  ('HSCV000003', 'DN', 'FLOOD',    90, 5, 'Hẻm ngập sâu, năm người chưa ra được.'),
  ('HSCV000004', 'DN', 'MEDICAL',  80, 1, 'Người bị thương do ngã, cần sơ cứu và đưa đến trạm y tế.'),
  ('HSCV000005', 'DN', 'MEDICAL',  70, 2, 'Hai người sốt cao sau khi lội nước, cần hỗ trợ y tế.'),
  ('HSCV000006', 'DN', 'TRAPPED',  60, 2, 'Hai người kẹt trong nhà do nước ngập cổng.'),
  ('HSCV000007', 'DN', 'TRAPPED',  50, 3, 'Ba người kẹt trên gác, nước chưa rút.'),
  ('HSCV000008', 'DN', 'FLOOD',    40, 4, 'Nước vào nhà ven sông, cần hỗ trợ di dời.'),
  ('HSCV000009', 'DN', 'FLOOD',    30, 3, 'Nhà bị cô lập bởi nước, cần xuồng.'),
  ('HSCV000010', 'HN', 'FLOOD',    28, 4, 'Nước tràn vào sân, cần xuồng đưa gia đình ra đường lớn.'),
  ('HSCV000011', 'HN', 'FLOOD',    20, 3, 'Ngõ ngập, người già khó di chuyển.'),
  ('HSCV000012', 'HN', 'MEDICAL',  12, 1, 'Người cao tuổi khó thở, cần sơ cứu.');

-- Each leg is one mission; the last leg of every case completes it.
CREATE TEMP TABLE th_leg (code text, seq int, team text, outcome text, note text, PRIMARY KEY (code, seq)) ON COMMIT DROP;
INSERT INTO th_leg VALUES
  ('HSCV000001', 1, 'Đội Đà Nẵng 1',   'COMPLETED', 'Đã đưa cả gia đình ra điểm an toàn bằng xuồng.'),
  ('HSCV000002', 1, 'Đội Đà Nẵng 1',   'COMPLETED', 'Đã sơ tán người già và hai người thân đến nơi cao ráo.'),
  ('HSCV000003', 1, 'Đội Đà Nẵng 1',   'FAILED',    'Xuồng không tiếp cận được hẻm vì dòng chảy mạnh và dây điện thấp.'),
  ('HSCV000003', 2, 'Đội Đà Nẵng 2', 'COMPLETED', 'Đã đưa năm người ra khỏi hẻm bằng xuồng nhỏ.'),
  ('HSCV000004', 1, 'Đội Đà Nẵng 3', 'COMPLETED', 'Đã sơ cứu tại chỗ và đưa người bị thương đến trạm y tế.'),
  ('HSCV000005', 1, 'Đội Đà Nẵng 3', 'COMPLETED', 'Đã khám, cấp thuốc hạ sốt và hướng dẫn theo dõi.'),
  ('HSCV000006', 1, 'Quân đội Đà Nẵng', 'COMPLETED', 'Đã phá cổng và đưa hai người ra ngoài an toàn.'),
  ('HSCV000007', 1, 'Đội dự phòng GA2', 'FAILED',    'Không vào được nhà vì nước còn quá sâu, cần phương tiện lớn hơn.'),
  ('HSCV000007', 2, 'Quân đội Đà Nẵng', 'COMPLETED', 'Đã dùng xuồng lớn đưa ba người xuống an toàn.'),
  ('HSCV000008', 1, 'Đội Đà Nẵng 2', 'COMPLETED', 'Đã di dời đồ đạc cần thiết và đưa bốn người sang nhà người thân.'),
  ('HSCV000009', 1, 'Đội dự phòng GA1', 'FAILED',    'Không liên lạc được với người báo tại hiện trường, đội quay về.'),
  ('HSCV000009', 2, 'Quân đội Đà Nẵng', 'COMPLETED', 'Đã tìm thấy gia đình và đưa ra điểm tập kết.'),
  ('HSCV000010', 1, 'Đội xuồng cứu hộ Bắc',     'COMPLETED', 'Đã đưa gia đình ra đường lớn bằng xuồng.'),
  ('HSCV000011', 1, 'Đội cứu hộ đa năng Bắc',   'FAILED',    'Đường vào ngõ bị ngập sâu, đội không tiếp cận được bằng xe.'),
  ('HSCV000011', 2, 'Đội xuồng cứu hộ Bắc',     'COMPLETED', 'Đã dùng xuồng đưa người già ra khỏi ngõ.'),
  ('HSCV000012', 1, 'Đội cứu hộ đa năng Bắc',   'COMPLETED', 'Đã sơ cứu, người cao tuổi ổn định và được đưa đến trạm y tế.');

CREATE TEMP TABLE th_sos ON COMMIT DROP AS
SELECT c.*,
       CASE c.hub WHEN 'DN' THEN '00000000-0000-4000-8000-0000000000c4'::uuid ELSE '00000000-0000-4000-8000-0000000000c1'::uuid END AS campaign_id,
       CASE c.hub WHEN 'DN' THEN 108.2120 ELSE 105.8500 END + (right(c.code, 2)::int - 6) * 0.004 AS lon,
       CASE c.hub WHEN 'DN' THEN 16.0420 ELSE 21.0340 END - 0.060 + (right(c.code, 2)::int % 4) * 0.006 AS lat,
       overlay(overlay(md5('c48-team-history-request-' || c.code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS request_id,
       overlay(overlay(md5('c48-team-history-submitted-' || c.code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS submitted_id,
       overlay(overlay(md5('c48-team-history-verified-' || c.code) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS verified_id
  FROM th_case c;
DELETE FROM th_sos s USING assistance_request r WHERE r.id = s.request_id OR r.tracking_code = s.code;

INSERT INTO assistance_request (id, tracking_code, campaign_id, campaign_match_state, incident_category_code, report_mode, reporter_user_id,
  reporter_name, reporter_contact_phone, description, status, priority, priority_basis, reporter_declared_danger, needs_rescue,
  needs_relief_supplies, work_cycle, attribution_locked_at, resolved_at, received_at, version)
SELECT s.request_id, s.code, s.campaign_id, 'MANUAL', s.category, 'SELF', '00000000-0000-4000-8000-00000000010f',
       'Người dân 1', '0900000001', s.note, 'CLOSED', 'P2', 'COMPLETE', false, true, false, 1,
       now() - make_interval(hours => s.age_h) + interval '10 minutes', now() - make_interval(hours => s.age_h) + interval '5 hours',
       now() - make_interval(hours => s.age_h), 9
  FROM th_sos s;
-- Rescue means danger to life (2026-12-15): every rescue SOS carries declared danger; a verified SOS serves one need.
UPDATE assistance_request SET reporter_declared_danger = true WHERE needs_rescue AND NOT reporter_declared_danger;

INSERT INTO request_subject (request_id, people_affected, children_count, elderly_count, location, location_source, contactability)
SELECT request_id, people, 0, 0, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 'MANUAL_PIN', 'REACHABLE' FROM th_sos;

INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, from_status, to_status, payload, occurred_at)
SELECT s.submitted_id, s.request_id, '00000000-0000-4000-8000-00000000010f', 'REQUEST_SUBMITTED', 'REPORTER', NULL, 'SUBMITTED',
       jsonb_build_object('public_text_code', 'RECEIVED', 'seed_fixture', true), r.received_at
  FROM th_sos s JOIN assistance_request r ON r.id = s.request_id;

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
  FROM th_sos s JOIN assistance_request r ON r.id = s.request_id;

INSERT INTO verification_decision (id, request_id, outcome, basis, reviewer_user_id, decided_at)
SELECT s.verified_id, s.request_id, 'VERIFIED', 'CONTACT_CONFIRMED', '00000000-0000-4000-8000-000000000102', now()
  FROM th_sos s;
UPDATE assistance_request r SET verification_revision = s.verified_id FROM th_sos s WHERE r.id = s.request_id;

-- ---------- missions ----------
CREATE TEMP TABLE th_mission ON COMMIT DROP AS
SELECT l.*, s.request_id, s.verified_id, s.age_h, t.id AS team_id, t.reporting_mode,
       overlay(overlay(md5('c48-team-history-mission-' || l.code || l.seq) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS mission_id,
       now() - make_interval(hours => s.age_h) + make_interval(mins => 20 + l.seq * 90) AS offered_at
  FROM th_leg l JOIN th_sos s ON s.code = l.code JOIN rescue_team t ON t.name = l.team;

INSERT INTO mission (id, request_id, team_id, work_cycle, status, mission_kind, coordinator_user_id, suggested_team_id, verification_revision, created_at, version)
SELECT mission_id, request_id, team_id, 1, outcome, 'RESCUE', '00000000-0000-4000-8000-000000000102', team_id, verified_id, offered_at, 5
  FROM th_mission;

-- OFFERED -> ACCEPTED -> EN_ROUTE -> ON_SCENE -> COMPLETED/FAILED. External teams are recorded by radio on their behalf.
INSERT INTO mission_event (id, mission_id, actor_user_id, from_status, to_status, recorded_basis, reported_by, reason, outcome_note, occurred_at, recorded_at)
SELECT overlay(overlay(md5('c48-team-history-event-' || m.mission_id || st.n) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
       m.mission_id, '00000000-0000-4000-8000-000000000102', st.from_s, st.to_s,
       CASE WHEN m.reporting_mode = 'COORDINATOR' AND st.n > 1 THEN 'RADIO' END,
       CASE WHEN m.reporting_mode = 'COORDINATOR' AND st.n > 1 THEN 'Trực ban của đội' END,
       CASE WHEN st.to_s = 'FAILED' THEN m.note
            WHEN m.reporting_mode = 'COORDINATOR' AND st.n > 1 THEN 'Ghi nhận theo báo cáo vô tuyến trong dữ liệu mẫu.' END,
       CASE WHEN st.to_s = 'COMPLETED' THEN m.note END,
       m.offered_at + make_interval(mins => st.minutes), m.offered_at + make_interval(mins => st.minutes)
  FROM th_mission m
  CROSS JOIN LATERAL (VALUES
    (1, NULL::text, 'OFFERED', 0), (2, 'OFFERED', 'ACCEPTED', 5), (3, 'ACCEPTED', 'EN_ROUTE', 15),
    (4, 'EN_ROUTE', 'ON_SCENE', 40), (5, 'ON_SCENE', m.outcome, 70)) AS st(n, from_s, to_s, minutes);
