-- Additive rescue fixtures. Never move a team that an operator has repositioned.
CREATE TEMP TABLE workload ON COMMIT DROP AS
SELECT f.*, r.campaign_id, r.incident_category_code AS category,
       ST_Project(s.location, f.metres, radians(90.0)) AS location,
       now() - make_interval(mins => f.minutes + 35) AS offered_at,
       overlay(overlay(md5('c48-workload-team-' || f.slug) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS team_id,
       overlay(overlay(md5('c48-workload-mission-' || f.slug) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS mission_id,
       overlay(overlay(md5('c48-workload-request-' || f.slug) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS request_id,
       overlay(overlay(md5('c48-workload-verified-' || f.slug) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS verified_id,
       overlay(overlay(md5('c48-workload-submitted-' || f.slug) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS submitted_id
  FROM assistance_request r JOIN request_subject s ON s.request_id=r.id
 CROSS JOIN (VALUES
   ('tired','Đội xuồng 01','CAHNAY0001',20,990),
   ('busy', 'Đội xuồng 02','CAHNAY0002',60,240),
   ('fresh','Đội xuồng 03',NULL,120,0)
 ) f(slug,name,code,metres,minutes)
 WHERE r.tracking_code='GHEPDN0002' AND r.verification_revision IS NOT NULL;

INSERT INTO rescue_team (id,name,team_kind,reporting_mode,external_contact_note,availability,contact_phone)
SELECT team_id,name,'GOVERNMENT','COORDINATOR','Trực ban xuồng cứu hộ (giả lập)','AVAILABLE',
       '09000800' || right(name,2) FROM workload ON CONFLICT DO NOTHING;
INSERT INTO team_skill (team_id,skill_code)
SELECT team_id,skill.code FROM workload CROSS JOIN skill ON CONFLICT DO NOTHING;
INSERT INTO team_position (team_id,location,captured_at,source,set_by_user_id)
SELECT team_id,location,now(),'COORDINATOR_REPORTED','00000000-0000-4000-8000-000000000102'
  FROM workload ON CONFLICT DO NOTHING;

CREATE TEMP TABLE workload_history ON COMMIT DROP AS
SELECT w.*, 3 AS people, 'Đã đưa ba người đến nơi an toàn.' AS note,
       ST_X(location::geometry) AS lon, ST_Y(location::geometry) AS lat
  FROM workload w WHERE code IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM assistance_request r WHERE r.id=w.request_id OR r.tracking_code=w.code);

INSERT INTO assistance_request (id, tracking_code, campaign_id, campaign_match_state, incident_category_code, report_mode, reporter_user_id,
  reporter_name, reporter_contact_phone, description, status, priority, priority_basis, reporter_declared_danger, needs_rescue,
  needs_relief_supplies, work_cycle, attribution_locked_at, resolved_at, received_at, version)
SELECT s.request_id, s.code, s.campaign_id, 'MANUAL', s.category, 'SELF', '00000000-0000-4000-8000-00000000010f',
       'Người dân 1', '0900000001', s.note, 'CLOSED', 'P2', 'COMPLETE', false, true, false, 1,
       s.offered_at - interval '5 minutes', now() - interval '29 minutes',
       s.offered_at - interval '15 minutes', 9
  FROM workload_history s;

INSERT INTO request_subject (request_id, people_affected, children_count, elderly_count, location, location_source, contactability)
SELECT request_id, people, 0, 0, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 'MANUAL_PIN', 'REACHABLE' FROM workload_history;

INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, from_status, to_status, payload, occurred_at)
SELECT s.submitted_id, s.request_id, '00000000-0000-4000-8000-00000000010f', 'REQUEST_SUBMITTED', 'REPORTER', NULL, 'SUBMITTED',
       jsonb_build_object('public_text_code', 'RECEIVED', 'seed_fixture', true), r.received_at
  FROM workload_history s JOIN assistance_request r ON r.id = s.request_id;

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
  FROM workload_history s JOIN assistance_request r ON r.id = s.request_id;

INSERT INTO verification_decision (id, request_id, outcome, basis, reviewer_user_id, decided_at)
SELECT s.verified_id, s.request_id, 'VERIFIED', 'CONTACT_CONFIRMED', '00000000-0000-4000-8000-000000000102', s.offered_at - interval '14 minutes'
  FROM workload_history s;
UPDATE assistance_request r SET verification_revision = s.verified_id FROM workload_history s WHERE r.id = s.request_id;

INSERT INTO mission (id, request_id, team_id, work_cycle, status, mission_kind, coordinator_user_id, suggested_team_id, verification_revision, created_at, version)
SELECT mission_id, request_id, team_id, 1, 'COMPLETED', 'RESCUE', '00000000-0000-4000-8000-000000000102', team_id, verified_id, offered_at, 5
  FROM workload_history;

-- OFFERED -> ACCEPTED -> EN_ROUTE -> ON_SCENE -> COMPLETED. External teams are recorded by radio on their behalf.
INSERT INTO mission_event (id, mission_id, actor_user_id, from_status, to_status, recorded_basis, reported_by, reason, outcome_note, occurred_at, recorded_at)
SELECT overlay(overlay(md5('c48-workload-event-' || m.mission_id || st.n) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
       m.mission_id, '00000000-0000-4000-8000-000000000102', st.from_s, st.to_s,
       CASE WHEN st.n > 1 THEN 'RADIO' END,
       CASE WHEN st.n > 1 THEN 'Trực ban của đội' END,
       CASE WHEN st.n > 1 THEN 'Ghi nhận theo báo cáo vô tuyến trong dữ liệu mẫu.' END,
       CASE WHEN st.to_s = 'COMPLETED' THEN m.note END,
       m.offered_at + make_interval(mins => st.minutes), m.offered_at + make_interval(mins => st.minutes)
  FROM workload_history m
  CROSS JOIN LATERAL (VALUES
    (1, NULL::text, 'OFFERED', 0), (2, 'OFFERED', 'ACCEPTED', 5), (3, 'ACCEPTED', 'EN_ROUTE', 15),
    (4, 'EN_ROUTE', 'ON_SCENE', 40), (5, 'ON_SCENE', 'COMPLETED', m.minutes + 5)) AS st(n, from_s, to_s, minutes);
