import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiConsoleSettings1796951000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE ai_console_settings (
        singleton boolean PRIMARY KEY CHECK (singleton),
        provider text NOT NULL CHECK (provider IN ('gemini','ollama')),
        model text CHECK (length(model) BETWEEN 1 AND 60),
        shadow_enabled boolean NOT NULL DEFAULT false
      );
      CREATE TABLE ai_console_audit (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_at timestamptz NOT NULL DEFAULT now(),
        previous_value jsonb NOT NULL,
        new_value jsonb NOT NULL,
        actor text NOT NULL CHECK (length(actor) BETWEEN 1 AND 128)
      );
      CREATE TRIGGER ai_console_audit_append_only BEFORE UPDATE OR DELETE ON ai_console_audit
        FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
      GRANT SELECT, INSERT, UPDATE ON ai_console_settings TO c48_response_app;
      GRANT INSERT ON ai_console_audit TO c48_response_app;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const rows = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM ai_console_audit) AS has_history');
    if (rows[0]?.has_history) throw new Error('Cannot roll back AI console settings while audit history exists');
    await queryRunner.query('DROP TABLE ai_console_audit, ai_console_settings');
  }
}
