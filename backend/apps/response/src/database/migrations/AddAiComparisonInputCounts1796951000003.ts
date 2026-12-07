import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiComparisonInputCounts1796951000003 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // The existing table-level Response and Grafana grants also apply to the new column.
    await queryRunner.query('ALTER TABLE ai_advisory_comparison ADD COLUMN input_counts jsonb');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('LOCK TABLE ai_advisory_comparison IN ACCESS EXCLUSIVE MODE');
    const rows = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM ai_advisory_comparison WHERE input_counts IS NOT NULL) AS has_counts');
    if (rows[0]?.has_counts) throw new Error('Cannot remove recorded AI comparison input counts');
    await queryRunner.query('ALTER TABLE ai_advisory_comparison DROP COLUMN input_counts');
  }
}
