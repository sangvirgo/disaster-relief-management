import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Demo data only: gives sample AI advice (labelled as sample data in the UI) to seeded SOS that have none, so an
 * already seeded database does not need a reset. Same statement as docs/backend/seed/seed-ai-samples-response.sql.
 * Real SOS never match: they carry a source address. A fresh database has no rows yet, so this does nothing there.
 */
export class SampleAdviceForSeededSos1797000000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`WITH base AS (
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
     AND NOT EXISTS (SELECT 1 FROM ai_advisory a WHERE a.request_id = r.id AND a.status = 'COMPLETED')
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
       'demo-fixture:sample', 'v20', 'v5', 'COMPLETED', 1, extracted, now(), now()
  FROM advice
ON CONFLICT (request_id, input_hash) DO NOTHING`);
  }

  // Sample advice is harmless to keep.
  async down(): Promise<void> {}
}
