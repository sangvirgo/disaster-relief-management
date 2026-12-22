import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Comparison runs are report data: reset-demo-data carries them over, so they must outlive the SOS they measured. */
export class KeepAiComparisonsAcrossResets1798100000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE ai_advisory_comparison DROP CONSTRAINT ai_advisory_comparison_request_id_fkey');
  }

  // Fails while a kept run points at an SOS that a reset removed.
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE ai_advisory_comparison ADD CONSTRAINT ai_advisory_comparison_request_id_fkey
      FOREIGN KEY (request_id) REFERENCES assistance_request(id)`);
  }
}
