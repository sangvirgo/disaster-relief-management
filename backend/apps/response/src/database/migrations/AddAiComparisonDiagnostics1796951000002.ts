import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiComparisonDiagnostics1796951000002 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE ai_advisory_comparison
        ADD COLUMN failure_reasons text[] NOT NULL DEFAULT '{}',
        ADD COLUMN provider_http_status integer CHECK (provider_http_status BETWEEN 100 AND 599),
        ADD COLUMN load_duration_ms integer CHECK (load_duration_ms >= 0),
        ADD COLUMN prompt_eval_duration_ms integer CHECK (prompt_eval_duration_ms >= 0),
        ADD COLUMN eval_duration_ms integer CHECK (eval_duration_ms >= 0),
        DROP CONSTRAINT ai_advisory_comparison_error_code_check,
        ADD CONSTRAINT ai_advisory_comparison_error_code_check CHECK (error_code IN (
          'AI_INVALID_OUTPUT', 'AI_PROVIDER_ERROR', 'AI_DAILY_LIMIT', 'AI_OLLAMA_TIMEOUT', 'AI_OLLAMA_NETWORK', 'AI_OLLAMA_HTTP'
        ));
      GRANT SELECT, INSERT ON ai_advisory_comparison TO c48_response_app;
      DO $role$
      BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname='c48_grafana_ai_reader') THEN
          GRANT SELECT ON ai_advisory_comparison TO c48_grafana_ai_reader;
        END IF;
      END $role$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('LOCK TABLE ai_advisory_comparison IN ACCESS EXCLUSIVE MODE');
    const rows = await queryRunner.query(`
      SELECT EXISTS (
        SELECT 1 FROM ai_advisory_comparison
        WHERE cardinality(failure_reasons) > 0 OR error_code IN ('AI_OLLAMA_TIMEOUT','AI_OLLAMA_NETWORK','AI_OLLAMA_HTTP')
           OR provider_http_status IS NOT NULL OR load_duration_ms IS NOT NULL
           OR prompt_eval_duration_ms IS NOT NULL OR eval_duration_ms IS NOT NULL
      ) AS has_diagnostics
    `);
    if (rows[0]?.has_diagnostics) throw new Error('Cannot roll back AI comparison diagnostics while records depend on them');
    await queryRunner.query(`
      ALTER TABLE ai_advisory_comparison
        DROP COLUMN failure_reasons,
        DROP COLUMN provider_http_status,
        DROP COLUMN load_duration_ms,
        DROP COLUMN prompt_eval_duration_ms,
        DROP COLUMN eval_duration_ms,
        DROP CONSTRAINT ai_advisory_comparison_error_code_check,
        ADD CONSTRAINT ai_advisory_comparison_error_code_check CHECK (error_code IN (
          'AI_INVALID_OUTPUT', 'AI_PROVIDER_ERROR', 'AI_DAILY_LIMIT'
        ));
    `);
  }
}
