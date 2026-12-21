-- Demo requests only. seed-tiered-advice-response.sql supplies matching v2 advice.
CREATE TEMP TABLE ai_sample (no int PRIMARY KEY, category text, description text, people int, children int, elderly int,
  danger boolean, rescue boolean, goods boolean, lon float8, lat float8) ON COMMIT DROP;
INSERT INTO ai_sample VALUES
(1, 'FLOOD', 'Nước đang dâng nhanh, lối ra tầng trệt đã ngập. Cả nhà đang kẹt trên gác, một cụ không tự đi được. Cần thuyền đến đón.',
 5, 1, 1, true, true, false, 108.2190, 16.0610),
(2, 'MEDICAL', 'Ông nội bị ngã chảy máu ở chân, đã băng tạm nhưng đường vào nhà đang ngập nên chưa đưa đi trạm y tế được.',
 3, 0, 1, false, true, false, 108.2050, 16.0330),
(3, 'FLOOD', 'Nhà ngập đến đầu gối, mọi người vẫn ở nơi khô ráo trên giường. Muốn được hỗ trợ chuyển sang điểm sơ tán trước khi trời tối.',
 4, 2, 0, false, true, false, 108.2260, 16.0480),
(4, 'SUPPLY_SHORTAGE', 'Nước đã rút, nhà an toàn nhưng hết gạo và nước uống. Xin được tiếp tế.',
 6, 0, 0, false, false, true, 108.1980, 16.0520),
(5, 'OTHER', 'Ở đây có chuyện rồi, nhờ giúp với.',
 NULL, NULL, NULL, false, true, false, 108.2330, 16.0700),
(6, 'TRAPPED', NULL,
 2, 0, 1, true, true, false, 108.2110, 16.0750),
-- Reported needs conflict with the narrative.
(7, 'LANDSLIDE', 'Đất sạt bít cửa trước, trong nhà còn người chưa ra được, nhờ đội đến đưa ra.',
 3, 1, 0, false, false, true, 108.1900, 16.0410);

ALTER TABLE ai_sample ADD COLUMN request_id uuid, ADD COLUMN event_id uuid, ADD COLUMN tracking_code text;
-- Valid RFC version and variant bits, which the API requires of identifiers.
UPDATE ai_sample SET
  tracking_code = 'C48SAM' || lpad(no::text, 4, '0'),
  request_id = overlay(overlay(md5('c48-ai-sample-request-' || no) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
  event_id = overlay(overlay(md5('c48-ai-sample-event-' || no) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid;
DELETE FROM ai_sample s USING assistance_request r WHERE r.id = s.request_id OR r.tracking_code = s.tracking_code;

INSERT INTO assistance_request (id, tracking_code, incident_category_code, report_mode, reporter_name, reporter_contact_phone,
  description, status, reporter_declared_danger, needs_rescue, needs_relief_supplies, received_at)
SELECT request_id, tracking_code, category, 'SELF', 'Người dân mẫu ' || no, '09006' || lpad(no::text, 5, '0'),
       description, 'SUBMITTED', danger, rescue, goods, now() - make_interval(days => 1, mins => no)
  FROM ai_sample;
-- Dated one day back: these SOS lie outside every campaign and must not sit at the top of the newest-first queue.
INSERT INTO request_subject (request_id, people_affected, children_count, elderly_count, location, location_source, contactability)
SELECT request_id, people, children, elderly, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 'MANUAL_PIN', 'REACHABLE'
  FROM ai_sample;
INSERT INTO request_event (id, request_id, event_type, visibility, to_status, payload, occurred_at)
SELECT s.event_id, s.request_id, 'REQUEST_SUBMITTED', 'REPORTER', 'SUBMITTED', '{"public_text_code":"RECEIVED"}', r.received_at
  FROM ai_sample s JOIN assistance_request r ON r.id = s.request_id;
