-- Sample AI advice for c48_response, written by hand for demos: NOT provider output.
-- The model name starts with 'demo-fixture:', which the Web UI labels "Dữ liệu mẫu".
-- Additive and idempotent. input_hash repeats aiAssessmentHash (ai-advisory-input.ts) for the inserted row, so a
-- sample turns STALE like any result once the SOS facts change. Keep prompt_version equal to ADVISORY_PROMPT_VERSION.
-- Descriptions must stay free of anything sanitizeAiDescription would rewrite, including double spaces.

CREATE TEMP TABLE ai_sample (no int PRIMARY KEY, category text, description text, people int, children int, elderly int,
  danger boolean, rescue boolean, goods boolean, lon float8, lat float8, extracted jsonb) ON COMMIT DROP;
INSERT INTO ai_sample VALUES
(1, 'FLOOD', 'Nước đang dâng nhanh, lối ra tầng trệt đã ngập. Cả nhà đang kẹt trên gác, một cụ không tự đi được. Cần thuyền đến đón.',
 5, 1, 1, true, true, false, 108.2190, 16.0610,
 '{"summary":"Người báo cho biết 5 người, gồm 1 trẻ em và 1 người cao tuổi, đang kẹt trên gác trong khi nước dâng nhanh và lối ra tầng trệt đã ngập. Một cụ không tự đi được và gia đình cần thuyền đến đón.","suggested_priority":"P1","priority_score":92,"weather_impact":"Người báo cho biết gia đình đang kẹt trên gác khi nước dâng, trong lúc dự báo 24 giờ tới còn mưa lớn. Mưa tiếp diễn có thể khiến thời gian mắc kẹt kéo dài.","indicators":["Ngập lụt","Có người mắc kẹt","Có trẻ em","Có người cao tuổi"],"priority_reasons":["Đang mắc kẹt khi nước dâng","Lối thoát đã bị ngập","Có người không tự di chuyển được"],"facts":{"people_affected":5,"children_count":1,"elderly_count":1,"life_threat":true,"needs_rescue":true,"needs_relief_supplies":false},"confidence":0.9}'),
(2, 'MEDICAL', 'Ông nội bị ngã chảy máu ở chân, đã băng tạm nhưng đường vào nhà đang ngập nên chưa đưa đi trạm y tế được.',
 3, 0, 1, true, true, false, 108.2050, 16.0330,
 '{"summary":"Người báo cho biết một người cao tuổi bị ngã chảy máu ở chân, đã được băng tạm. Đường vào nhà đang ngập nên chưa thể đưa đến trạm y tế.","suggested_priority":"P2","priority_score":58,"weather_impact":"Chưa có dữ liệu thời tiết phù hợp","indicators":["Sự cố y tế","Có người cao tuổi","Cần cứu hộ"],"priority_reasons":["Người cao tuổi bị thương","Chưa tiếp cận được cơ sở y tế","Chưa rõ máu đã cầm hay chưa"],"facts":{"people_affected":3,"elderly_count":1,"life_threat":true,"needs_rescue":true,"needs_relief_supplies":false},"confidence":0.75}'),
(3, 'FLOOD', 'Nhà ngập đến đầu gối, mọi người vẫn ở nơi khô ráo trên giường. Muốn được hỗ trợ chuyển sang điểm sơ tán trước khi trời tối.',
 4, 2, 0, true, true, false, 108.2260, 16.0480,
 '{"summary":"Người báo cho biết 4 người, trong đó có 2 trẻ em, đang ở chỗ khô trong căn nhà ngập đến đầu gối. Gia đình muốn chuyển đến điểm sơ tán trước khi trời tối.","suggested_priority":"P3","priority_score":38,"weather_impact":"Chưa có dữ liệu thời tiết phù hợp","indicators":["Ngập lụt","Có trẻ em","Cần cứu hộ"],"priority_reasons":["Hiện còn chỗ khô ráo","Có trẻ em cần sơ tán","Chưa ghi nhận người bị thương"],"facts":{"people_affected":4,"children_count":2,"life_threat":true,"needs_rescue":true,"needs_relief_supplies":false},"confidence":0.8}'),
(4, 'SUPPLY_SHORTAGE', 'Nước đã rút, nhà an toàn nhưng hết gạo và nước uống. Xin được tiếp tế.',
 6, 0, 0, false, false, true, 108.1980, 16.0520,
 '{"summary":"Người báo cho biết nước đã rút và nhà an toàn, nhưng 6 người đã hết gạo và nước uống, cần được tiếp tế.","suggested_priority":"P4","priority_score":15,"weather_impact":"Chưa có dữ liệu thời tiết phù hợp","indicators":["Thiếu hàng cứu trợ"],"priority_reasons":["Nơi ở đã an toàn","Nhu cầu là lương thực và nước uống"],"facts":{"people_affected":6,"life_threat":false,"needs_rescue":false,"needs_relief_supplies":true},"confidence":0.85}'),
(5, 'OTHER', 'Ở đây có chuyện rồi, nhờ giúp với.',
 NULL, NULL, NULL, false, true, false, 108.2330, 16.0700,
 '{"summary":"Người báo cho biết cần giúp đỡ nhưng chưa kể sự việc, số người hay mức độ nguy hiểm.","suggested_priority":null,"priority_score":null,"weather_impact":"Chưa có dữ liệu thời tiết phù hợp","indicators":["Chưa rõ loại sự cố"],"priority_reasons":["Cần gọi lại để hỏi sự việc","Chưa rõ số người cần hỗ trợ"],"facts":{},"confidence":0.2}'),
(6, 'TRAPPED', NULL,
 2, 0, 1, true, true, false, 108.2110, 16.0750,
 '{"summary":"Người báo chọn tình huống mắc kẹt, cần cứu hộ cho 2 người, trong đó có 1 người cao tuổi, và khai đang gặp nguy hiểm. Người báo chưa kể thêm chi tiết.","suggested_priority":"P2","priority_score":62,"weather_impact":"Chưa có dữ liệu thời tiết phù hợp","indicators":["Có người mắc kẹt","Có người cao tuổi","Cần cứu hộ"],"priority_reasons":["Người báo khai đang gặp nguy hiểm","Có người cao tuổi","Chưa có mô tả để xác định mức độ"],"facts":{"people_affected":2,"elderly_count":1,"needs_rescue":true,"needs_relief_supplies":false},"confidence":0.45}'),
-- The record says no rescue needed while the narrative asks for it: shows the mismatch warning.
(7, 'LANDSLIDE', 'Đất sạt bít cửa trước, trong nhà còn người chưa ra được, nhờ đội đến đưa ra.',
 3, 1, 0, false, false, true, 108.1900, 16.0410,
 '{"summary":"Người báo cho biết đất sạt đã bít cửa trước và trong nhà còn người chưa ra được, cần đội đến đưa ra ngoài.","suggested_priority":"P1","priority_score":78,"weather_impact":"Chưa có dữ liệu thời tiết phù hợp","indicators":["Sạt lở đất","Có người mắc kẹt","Có trẻ em"],"priority_reasons":["Lối ra bị đất bít","Còn người chưa thoát ra được","Có trẻ em"],"facts":{"people_affected":3,"children_count":1,"life_threat":true,"needs_rescue":true},"confidence":0.7}');

ALTER TABLE ai_sample ADD COLUMN request_id uuid, ADD COLUMN event_id uuid, ADD COLUMN advisory_id uuid, ADD COLUMN tracking_code text;
-- Valid RFC version and variant bits, which the API requires of identifiers.
UPDATE ai_sample SET
  tracking_code = 'C48SAM' || lpad(no::text, 4, '0'),
  request_id = overlay(overlay(md5('c48-ai-sample-request-' || no) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
  event_id = overlay(overlay(md5('c48-ai-sample-event-' || no) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid,
  advisory_id = overlay(overlay(md5('c48-ai-sample-advisory-' || no) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid;
DELETE FROM ai_sample s USING assistance_request r WHERE r.id = s.request_id OR r.tracking_code = s.tracking_code;

INSERT INTO assistance_request (id, tracking_code, incident_category_code, report_mode, reporter_name, reporter_contact_phone,
  description, status, reporter_declared_danger, needs_rescue, needs_relief_supplies, received_at)
SELECT request_id, tracking_code, category, 'SELF', 'Người dân mẫu ' || no, '09006' || lpad(no::text, 5, '0'),
       description, 'SUBMITTED', danger, rescue, goods, now() - make_interval(days => 1, mins => no)
  FROM ai_sample;
-- Rescue means danger to life (2026-12-15): every rescue SOS carries declared danger; a verified SOS serves one need.
UPDATE assistance_request SET reporter_declared_danger = true WHERE needs_rescue AND NOT reporter_declared_danger;
-- Dated one day back: these SOS lie outside every campaign and must not sit at the top of the newest-first queue.
INSERT INTO request_subject (request_id, people_affected, children_count, elderly_count, location, location_source, contactability)
SELECT request_id, people, children, elderly, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 'MANUAL_PIN', 'REACHABLE'
  FROM ai_sample;
INSERT INTO request_event (id, request_id, event_type, visibility, to_status, payload, occurred_at)
SELECT s.event_id, s.request_id, 'REQUEST_SUBMITTED', 'REPORTER', 'SUBMITTED', '{"public_text_code":"RECEIVED"}', r.received_at
  FROM ai_sample s JOIN assistance_request r ON r.id = s.request_id;

INSERT INTO ai_advisory (id, request_id, request_version, input_hash, model, prompt_version, schema_version,
  status, attempts, extracted_json, created_at, completed_at)
SELECT s.advisory_id, r.id, r.version,
       encode(sha256(convert_to(
         '{"schema_version":"v6","prompt_version":"v20","request_version":' || r.version || ',"work_cycle":' || r.work_cycle
         || ',"input_mode":"SANITIZED_NARRATIVE","input":{"incident_category_code":' || to_json(r.incident_category_code)::text
         || ',"description":' || to_json(coalesce(r.description, ''))::text
         || ',"people_affected":' || coalesce(rs.people_affected::text, 'null')
         || ',"children_count":' || coalesce(rs.children_count::text, 'null')
         || ',"elderly_count":' || coalesce(rs.elderly_count::text, 'null')
         || ',"reporter_declared_danger":' || r.reporter_declared_danger::text
         || ',"needs_rescue":' || r.needs_rescue::text
         || ',"needs_relief_supplies":' || r.needs_relief_supplies::text || '}}', 'UTF8')), 'hex'),
       'demo-fixture:sample', 'v20', 'v5', 'COMPLETED', 1, s.extracted, r.received_at, r.received_at + interval '20 seconds'
  FROM ai_sample s JOIN assistance_request r ON r.id = s.request_id JOIN request_subject rs ON rs.request_id = r.id;

-- Advice for every other seeded SOS (demo code prefixes) that has none yet, built from its own facts.
-- Real SOS are never touched, and an existing advisory (from the provider or from above) is never replaced.
WITH base AS (
  SELECT r.id, r.version, r.work_cycle, r.incident_category_code AS code, r.description, r.reporter_declared_danger AS danger,
         r.needs_rescue AS rescue, r.needs_relief_supplies AS goods, r.received_at,
         rs.people_affected AS people, rs.children_count AS children, rs.elderly_count AS elderly,
         coalesce(r.priority::text, CASE WHEN r.reporter_declared_danger THEN 'P1' WHEN NOT r.needs_rescue THEN 'P4'
           WHEN coalesce(rs.children_count, 0) + coalesce(rs.elderly_count, 0) > 0 THEN 'P2' ELSE 'P3' END) AS priority,
         CASE r.incident_category_code WHEN 'FLOOD' THEN 'Ngập lụt' WHEN 'STORM' THEN 'Bão' WHEN 'LANDSLIDE' THEN 'Sạt lở đất'
           WHEN 'FIRE' THEN 'Hỏa hoạn' WHEN 'TRAPPED' THEN 'Mắc kẹt' WHEN 'MEDICAL' THEN 'Sự cố y tế'
           WHEN 'SUPPLY_SHORTAGE' THEN 'Thiếu nhu yếu phẩm' ELSE 'Sự cố khác' END AS incident
    FROM assistance_request r JOIN request_subject rs ON rs.request_id = r.id
   -- Seeded SOS only: demo code prefixes and no source address (real intake always records one).
   WHERE r.tracking_code ~ '^(C48|GHEP|TRNG|STEP|APPHN|HSCV|DANANG|QBNH|HATNH|QNGA|QNHN|HVE)' AND r.source_ip_hash IS NULL
     AND NOT EXISTS (SELECT 1 FROM ai_advisory a WHERE a.request_id = r.id)
), advice AS (
  SELECT b.*, jsonb_build_object(
      'summary', 'Người báo cho biết sự việc: ' || lower(b.incident)
        || coalesce(', ' || b.people || ' người cần hỗ trợ', ', chưa rõ số người')
        || CASE WHEN b.rescue AND b.goods THEN ', cần cứu hộ và hàng cứu trợ.' WHEN b.rescue THEN ', cần cứu hộ.'
                WHEN b.goods THEN ', cần hàng cứu trợ.' ELSE '.' END,
      'suggested_priority', b.priority,
      'priority_score', CASE b.priority WHEN 'P1' THEN 80 WHEN 'P2' THEN 60 WHEN 'P3' THEN 38 ELSE 15 END
        + get_byte(decode(md5(b.id::text), 'hex'), 0) % 12,
      'weather_impact', 'Chưa có dữ liệu thời tiết phù hợp',
      'indicators', to_jsonb(array_remove(ARRAY[b.incident, CASE WHEN b.children > 0 THEN 'Có trẻ em' END,
        CASE WHEN b.elderly > 0 THEN 'Có người cao tuổi' END, CASE WHEN b.rescue THEN 'Cần cứu hộ' END,
        CASE WHEN b.goods THEN 'Thiếu hàng cứu trợ' END], NULL)),
      'priority_reasons', to_jsonb(array_remove(ARRAY[
        CASE WHEN b.danger THEN 'Người báo khai đang nguy hiểm tính mạng' END,
        CASE WHEN b.rescue THEN 'Người báo cần được cứu hộ' ELSE 'Chưa ghi nhận nhu cầu cứu hộ' END,
        CASE WHEN coalesce(b.children, 0) + coalesce(b.elderly, 0) > 0 THEN 'Có trẻ em hoặc người cao tuổi' END,
        CASE WHEN b.goods THEN 'Cần bổ sung nhu yếu phẩm' END], NULL)),
      'facts', jsonb_strip_nulls(jsonb_build_object('people_affected', b.people, 'children_count', b.children,
        'elderly_count', b.elderly, 'needs_rescue', b.rescue, 'needs_relief_supplies', b.goods)),
      'confidence', 0.7) AS extracted
    FROM base b
)
INSERT INTO ai_advisory (request_id, request_version, input_hash, model, prompt_version, schema_version,
  status, attempts, extracted_json, created_at, completed_at)
SELECT id, version,
       encode(sha256(convert_to(
         '{"schema_version":"v6","prompt_version":"v20","request_version":' || version || ',"work_cycle":' || work_cycle
         || ',"input_mode":"SANITIZED_NARRATIVE","input":{"incident_category_code":' || to_json(code)::text
         || ',"description":' || to_json(coalesce(description, ''))::text
         || ',"people_affected":' || coalesce(people::text, 'null')
         || ',"children_count":' || coalesce(children::text, 'null')
         || ',"elderly_count":' || coalesce(elderly::text, 'null')
         || ',"reporter_declared_danger":' || danger::text
         || ',"needs_rescue":' || rescue::text
         || ',"needs_relief_supplies":' || goods::text || '}}', 'UTF8')), 'hex'),
       'demo-fixture:sample', 'v20', 'v5', 'COMPLETED', 1, extracted, received_at, received_at + interval '20 seconds'
  FROM advice
ON CONFLICT (request_id, input_hash) DO NOTHING;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM assistance_request r WHERE r.status = 'SUBMITTED' AND r.source_ip_hash IS NULL
      AND r.tracking_code ~ '^(GHEP|TRNG|STEP|APPHN|DANANG)'
      AND NOT EXISTS (SELECT 1 FROM ai_advisory a WHERE a.request_id = r.id))
  THEN RAISE EXCEPTION 'Seeded SOS without sample AI advice'; END IF;
END $$;
