import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiAdvisoryComparison1796951000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE ai_advisory_comparison (
        run_id uuid NOT NULL,
        slot smallint NOT NULL CHECK (slot IN (1,2)),
        request_id uuid NOT NULL REFERENCES assistance_request(id),
        input_hash text NOT NULL CHECK (length(input_hash)=64),
        advisory_input_hash text NOT NULL,
        prompt_version text NOT NULL,
        model text NOT NULL CHECK (length(model) BETWEEN 1 AND 60),
        provider text NOT NULL CHECK (provider IN ('gemini','ollama')),
        source text NOT NULL CHECK (source IN ('manual','shadow','benchmark','warmup')),
        status text NOT NULL CHECK (status IN ('COMPLETED','FAILED')),
        error_code text CHECK (error_code IS NULL OR error_code IN ('AI_INVALID_OUTPUT','AI_PROVIDER_ERROR','AI_DAILY_LIMIT')),
        latency_ms integer NOT NULL CHECK (latency_ms>=0),
        extracted_json jsonb,
        valid_extraction boolean NOT NULL,
        counts_match_input boolean NOT NULL,
        has_vietnamese boolean NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (run_id,slot),
        CHECK ((status='COMPLETED') = (error_code IS NULL)),
        CHECK (status<>'COMPLETED' OR (valid_extraction AND counts_match_input AND has_vietnamese))
      );
      CREATE INDEX ai_advisory_comparison_request_idx ON ai_advisory_comparison (request_id, created_at DESC);
      CREATE TRIGGER ai_advisory_comparison_append_only BEFORE UPDATE OR DELETE ON ai_advisory_comparison
        FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
      GRANT SELECT, INSERT ON ai_advisory_comparison TO c48_response_app;
      DO $role$
      BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname='c48_grafana_ai_reader') THEN
          GRANT USAGE ON SCHEMA public TO c48_grafana_ai_reader;
          GRANT SELECT ON ai_advisory, ai_advisory_comparison TO c48_grafana_ai_reader;
        END IF;
      END $role$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const rows = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM ai_advisory_comparison) AS has_history');
    if (rows[0]?.has_history) throw new Error('Cannot roll back AI comparisons while history exists');
    await queryRunner.query('DROP TABLE ai_advisory_comparison');
    await queryRunner.query(`
      DO $role$ BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname='c48_grafana_ai_reader') THEN
          REVOKE SELECT ON ai_advisory FROM c48_grafana_ai_reader;
        END IF;
      END $role$;
    `);
  }
}
