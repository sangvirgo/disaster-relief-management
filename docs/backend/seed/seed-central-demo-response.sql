-- Central Vietnam dispatch demo for c48_response: SOS clusters, scattered SOS and external teams.
-- Synthetic records only. Additive and idempotent; runs after the base and expansion seeds.
-- Team positions expire after 30 minutes: report them again in the Web UI before a dispatch demo.

CREATE TEMP TABLE central_hub (hub int PRIMARY KEY, code_prefix text, place text, campaign_id uuid, lon float8, lat float8) ON COMMIT DROP;
INSERT INTO central_hub VALUES
  (1, 'DANANG', 'Đà Nẵng',    '00000000-0000-4000-8000-0000000000c4', 108.2120, 16.0420),
  (2, 'QBNH', 'Quảng Bình', '00000000-0000-4000-8000-0000000000c9', 106.6080, 17.4680),
  (3, 'HATNH', 'Hà Tĩnh',    '00000000-0000-4000-8000-0000000000ca', 105.9000, 18.3430),
  (4, 'QNGA', 'Quảng Ngãi', '00000000-0000-4000-8000-0000000000cb', 108.7980, 15.1210),
  (5, 'QNHN', 'Quy Nhơn',   '00000000-0000-4000-8000-0000000000cc', 109.2120, 13.7790),
  (6, 'HVE', 'Huế',        NULL,                                   107.5900, 16.4640);  -- campaign paused: direct dispatch only

-- Kept small on purpose: dozens of pins in one area made the map lag. Slots 1-5 sit within about 1 km of the hub so they can be grouped (a verified SOS is rescue or relief, never both); 8 is unverified and asks for both, so verifying it splits the goods into a relief SOS; 19-21 are one incident reported three times.
CREATE TEMP TABLE central_case (slot int PRIMARY KEY, category text, status text, priority text, rescue boolean, goods boolean,
  dlon float8, dlat float8, people int, note text) ON COMMIT DROP;
INSERT INTO central_case VALUES
  (1,  'FLOOD',     'TRIAGED',   'P1', true,  false,  0.0000,  0.0000, 4, 'Nước ngập quá ngực, người già mắc kẹt trong nhà.'),
  (2,  'FLOOD',     'TRIAGED',   'P1', true,  false,  0.0020,  0.0010, 5, 'Gia đình có trẻ sơ sinh cần sơ tán gấp, nước đang lên.'),
  (3,  'FLOOD',     'TRIAGED',   'P2', true,  false, -0.0020,  0.0015, 3, 'Nước đang lên, cần xuồng đưa đi sơ tán.'),
  (5,  'FLOOD',     'TRIAGED',   'P2', false, true,  -0.0015, -0.0015, 6, 'Cần gạo, mì gói và nước đóng chai cho 6 người.'),
  (8,  'FLOOD',     'SUBMITTED', NULL, true,  true,  -0.0035,  0.0000, 3, 'Nước tràn vào nhà, cụ già không tự đi được; cả nhà đã hết nước uống.');
-- Three reports of one incident (same category and needs, similar text, within 200 m) for the duplicate-merge demo.
INSERT INTO central_case VALUES
  (19, 'FLOOD', 'SUBMITTED', NULL, true, false, 0.0080, -0.0060, 5, 'Gia đình kẹt trên mái nhà cạnh chợ, nước đang lên nhanh, cần xuồng.'),
  (20, 'FLOOD', 'SUBMITTED', NULL, true, false, 0.0084, -0.0063, 5, 'Gia đình kẹt trên mái nhà cạnh chợ, nước lên nhanh, xin xuồng cứu.'),
  (21, 'FLOOD', 'SUBMITTED', NULL, true, false, 0.0077, -0.0058, 4, 'Hàng xóm báo: có gia đình kẹt trên mái nhà cạnh chợ, nước đang lên.');

-- One shelter with confirmed supply demand for the warehouse shortage demo.
INSERT INTO central_case VALUES
  (22, 'FLOOD', 'TRIAGED', 'P2', false, true, -0.018, 0.008, 80,
   'Điểm sơ tán có 80 người. Cần 240 lít nước sạch đóng can và 160 gói mì cho hôm nay.');

CREATE TEMP TABLE central_sos ON COMMIT DROP AS
SELECT h.hub, h.place, h.campaign_id, c.*, h.lon + c.dlon AS lon, h.lat + c.dlat AS lat,
       md5('c48-central-request-' || h.hub || '-' || c.slot) AS request_hex,
       md5('c48-central-event-' || h.hub || '-' || c.slot) AS event_hex,
       h.code_prefix || lpad(c.slot::text, 10 - length(h.code_prefix), '0') AS tracking_code
  FROM central_hub h CROSS JOIN central_case c
 WHERE c.slot <> 22 OR (h.hub = 1 AND EXISTS (
   SELECT 1 FROM campaign WHERE id = h.campaign_id AND status = 'ACTIVE'
 ));
-- Valid RFC version and variant bits, which the API requires of identifiers.
ALTER TABLE central_sos ADD COLUMN request_id uuid, ADD COLUMN event_id uuid;
UPDATE central_sos SET
  request_id = CASE WHEN slot = 22 THEN '00000000-0000-4000-8000-00000000f022'::uuid
                    ELSE overlay(overlay(request_hex placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid END,
  event_id = overlay(overlay(event_hex placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid;
-- Only newly inserted requests get subjects, events and a verification pointer.
DELETE FROM central_sos s USING assistance_request r WHERE r.id = s.request_id OR r.tracking_code = s.tracking_code;

INSERT INTO assistance_request (id, tracking_code, campaign_id, campaign_match_state, incident_category_code, report_mode,
  reporter_name, reporter_contact_phone, description, status, priority, priority_basis, needs_rescue, needs_relief_supplies,
  received_at, version, attribution_locked_at, logistics_admitted_at)
SELECT s.request_id, s.tracking_code, c.id, CASE WHEN c.id IS NULL THEN 'UNMATCHED' ELSE 'MANUAL' END, s.category, 'SELF',
       'Người dân ' || s.place, '09005' || lpad((s.hub * 100 + s.slot)::text, 5, '0'), s.note || ' Khu vực ' || s.place || '.',
       s.status::request_status, s.priority, CASE WHEN s.priority IS NOT NULL THEN 'COMPLETE' END, s.rescue, s.goods,
       now() - make_interval(mins => s.slot * 3 + s.hub), CASE WHEN s.status = 'TRIAGED' THEN 4 ELSE 1 END,
       CASE WHEN s.slot = 22 THEN now() END, CASE WHEN s.slot = 22 THEN now() END
  FROM central_sos s LEFT JOIN campaign c ON c.id = s.campaign_id AND c.status = 'ACTIVE';
-- Rescue means danger to life (2026-12-15): every rescue SOS carries declared danger; a verified SOS serves one need.
UPDATE assistance_request SET reporter_declared_danger = true WHERE needs_rescue AND NOT reporter_declared_danger;

INSERT INTO request_subject (request_id, people_affected, location, location_source, contactability)
SELECT request_id, people, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 'MANUAL_PIN', 'REACHABLE' FROM central_sos;

INSERT INTO request_event (id, request_id, actor_user_id, event_type, visibility, from_status, to_status, payload, occurred_at)
SELECT s.event_id, s.request_id, '00000000-0000-4000-8000-000000000102', 'REQUEST_VERIFIED', 'REPORTER', 'VERIFYING', 'VERIFIED',
       jsonb_build_object('public_text_code', 'REQUEST_VERIFIED', 'basis', 'CONTACT_CONFIRMED', 'approved_facts', jsonb_build_object(
         'report_mode', r.report_mode, 'incident_category_code', r.incident_category_code, 'description', r.description,
         'reporter_name', r.reporter_name, 'reporter_contact_phone', r.reporter_contact_phone, 'reporter_declared_danger', r.reporter_declared_danger,
         'needs_rescue', r.needs_rescue, 'needs_relief_supplies', r.needs_relief_supplies, 'campaign_id', r.campaign_id,
         'people_affected', s.people, 'location', jsonb_build_object('type', 'Point', 'coordinates', jsonb_build_array(s.lon, s.lat),
         'source', 'MANUAL_PIN'))),
       r.received_at + interval '1 minute'
  FROM central_sos s JOIN assistance_request r ON r.id = s.request_id WHERE s.status = 'TRIAGED';

INSERT INTO verification_decision (id, request_id, outcome, basis, reviewer_user_id, decided_at)
SELECT s.event_id, s.request_id, 'VERIFIED', 'CONTACT_CONFIRMED', '00000000-0000-4000-8000-000000000102', now()
  FROM central_sos s WHERE s.status = 'TRIAGED';

UPDATE assistance_request r SET verification_revision = s.event_id
  FROM central_sos s WHERE r.id = s.request_id AND s.status = 'TRIAGED';

-- ---------- external teams: short names per area; team 3 lacks the rescue skills (hidden in rescue dispatch) ----------
CREATE TEMP TABLE central_team ON COMMIT DROP AS
SELECT h.*, t.*, overlay(overlay(md5('c48-central-team-' || h.hub || '-' || t.no) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS team_id
  FROM central_hub h CROSS JOIN (VALUES
    (1, 'Xuồng',    ARRAY['BOAT','FIRST_AID'],            0.006,  0.004),
    (2, 'Cơ động',  ARRAY['BOAT','FIRST_AID','CLIMBING'], -0.012, -0.006),
    (3, 'Vận tải',  ARRAY['TRUCK_DRIVER','RADIO'],        0.003, -0.005),
    (4, 'Quân đội', ARRAY['BOAT','FIRST_AID','CLIMBING'], 0.009, -0.003),
    (5, 'Dân quân', ARRAY['BOAT','FIRST_AID','CLIMBING'], -0.005, 0.008),
    (6, 'Y tế',     ARRAY['BOAT','FIRST_AID'],            -0.008, 0.002)
  ) AS t(no, label, skills, dlon, dlat)
 -- Demo for the council: outside teams are cut to one per area (Quan doi); in-system app teams below carry the dispatch demo.
 WHERE t.no = 4;

INSERT INTO rescue_team (id, name, team_kind, reporting_mode, external_contact_note, availability)
SELECT team_id, label || ' ' || place, 'GOVERNMENT', 'COORDINATOR', 'Liên hệ qua trực ban ' || place || ' (giả lập).', 'AVAILABLE'
  FROM central_team ON CONFLICT (id) DO NOTHING;
INSERT INTO team_skill (team_id, skill_code)
SELECT team_id, unnest(skills) FROM central_team ON CONFLICT DO NOTHING;
INSERT INTO team_position (team_id, location, captured_at, source, set_by_user_id)
SELECT team_id, ST_SetSRID(ST_MakePoint(lon + dlon, lat + dlat), 4326)::geography, now(), 'COORDINATOR_REPORTED',
       '00000000-0000-4000-8000-000000000102'
  FROM central_team
ON CONFLICT (team_id) DO UPDATE SET captured_at = EXCLUDED.captured_at;

-- In-system drill teams: five per area beside the SOS cluster, each with a leader account doitruong<area><n>
-- (seed-central-team-leaders-identity.sql builds the same identifiers).
CREATE TEMP TABLE central_app_team ON COMMIT DROP AS
SELECT h.*, t.*,
       overlay(overlay(md5('c48-drill-team-' || a.abbr || t.slot) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS team_id,
       overlay(overlay(md5('c48-drill-leader-' || a.abbr || t.slot) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS leader_id
  FROM central_hub h
  JOIN (VALUES (1, 'dn'), (2, 'qb'), (3, 'ht'), (4, 'qng'), (5, 'qnh'), (6, 'hue')) AS a(hub_no, abbr) ON a.hub_no = h.hub
 CROSS JOIN (VALUES (1, 0.0030, 0.0020), (2, -0.0030, -0.0020), (3, 0.0010, -0.0035), (4, 0.0045, 0.0030), (5, -0.0045, 0.0005)) AS t(slot, dlon, dlat);

INSERT INTO rescue_team (id, name, team_kind, reporting_mode, availability)
SELECT team_id, 'Đội ' || place || ' ' || slot, 'VOLUNTEER', 'APP', 'AVAILABLE' FROM central_app_team
ON CONFLICT DO NOTHING;

INSERT INTO team_member (team_id, user_id, member_role, leader_phone)
SELECT demo.team_id, demo.leader_id, 'LEADER', '0900098' || lpad((demo.hub * 10 + demo.slot)::text, 3, '0')
  FROM central_app_team demo JOIN rescue_team t ON t.id=demo.team_id AND t.reporting_mode='APP'
 WHERE NOT EXISTS (SELECT 1 FROM team_member m WHERE m.team_id=demo.team_id AND m.user_id=demo.leader_id)
ON CONFLICT DO NOTHING;

INSERT INTO team_position (team_id, location, captured_at, source, set_by_user_id)
SELECT demo.team_id, ST_SetSRID(ST_MakePoint(demo.lon + demo.dlon, demo.lat + demo.dlat), 4326)::geography,
       now(), 'MANUAL_PIN', demo.leader_id
  FROM central_app_team demo JOIN team_member m
    ON m.team_id=demo.team_id AND m.user_id=demo.leader_id AND m.member_role='LEADER' AND m.left_at IS NULL
ON CONFLICT (team_id) DO UPDATE SET captured_at = EXCLUDED.captured_at;
