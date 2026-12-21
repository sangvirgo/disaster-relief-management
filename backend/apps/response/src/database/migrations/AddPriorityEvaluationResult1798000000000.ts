import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Offline priority-suggestion evaluation results (eval-priority.ts --publish); append-only, read by Grafana. */
export class AddPriorityEvaluationResult1798000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE priority_evaluation_result (
        run_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        method text NOT NULL CHECK (length(method) BETWEEN 1 AND 40),
        policy_version text NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 60),
        split text NOT NULL CHECK (split IN ('dev','test','all')),
        rater_kind text NOT NULL CHECK (rater_kind IN ('LLM_AGENT','HUMAN')),
        n integer NOT NULL CHECK (n>=0),
        coverage numeric CHECK (coverage IS NULL OR coverage BETWEEN 0 AND 1),
        kappa numeric CHECK (kappa IS NULL OR kappa BETWEEN -1 AND 1),
        kappa_ci_low numeric,
        kappa_ci_high numeric,
        exact_agreement numeric CHECK (exact_agreement IS NULL OR exact_agreement BETWEEN 0 AND 1),
        p1_undertriage numeric CHECK (p1_undertriage IS NULL OR p1_undertriage BETWEEN 0 AND 1),
        p1_undertriage_ci_low numeric,
        p1_undertriage_ci_high numeric,
        overtriage numeric CHECK (overtriage IS NULL OR overtriage BETWEEN 0 AND 1),
        abstention numeric CHECK (abstention IS NULL OR abstention BETWEEN 0 AND 1),
        details jsonb NOT NULL DEFAULT '{}'::jsonb,
        PRIMARY KEY (run_id, method, split)
      );
      CREATE INDEX priority_evaluation_result_created_idx ON priority_evaluation_result (created_at DESC);
      CREATE TRIGGER priority_evaluation_result_append_only BEFORE UPDATE OR DELETE ON priority_evaluation_result
        FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
      GRANT SELECT, INSERT ON priority_evaluation_result TO c48_response_app;
      DO $role$
      BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname='c48_grafana_ai_reader') THEN
          GRANT USAGE ON SCHEMA public TO c48_grafana_ai_reader;
          GRANT SELECT ON priority_evaluation_result TO c48_grafana_ai_reader;
        END IF;
      END $role$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const rows = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM priority_evaluation_result) AS has_history');
    if (rows[0]?.has_history) throw new Error('Cannot roll back priority evaluation results while history exists');
    await queryRunner.query('DROP TABLE priority_evaluation_result');
  }
}
