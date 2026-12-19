import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddNeedExtractionRevision1797632000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE need_extraction_log ADD COLUMN extraction_revision text');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE need_extraction_log DROP COLUMN extraction_revision');
  }
}
