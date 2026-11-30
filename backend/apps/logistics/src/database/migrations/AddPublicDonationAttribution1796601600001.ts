import { MigrationInterface, QueryRunner } from 'typeorm';

/** Donor attribution is public only when explicitly selected in the declaration. */
export class AddPublicDonationAttribution1796601600001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE donation_declaration
      ADD COLUMN IF NOT EXISTS public_display_name boolean NOT NULL DEFAULT false`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE donation_declaration DROP COLUMN IF EXISTS public_display_name');
  }
}
