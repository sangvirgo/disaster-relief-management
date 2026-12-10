import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTeamContactPhone1797000000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE rescue_team ADD COLUMN contact_phone text
      CHECK (contact_phone ~ '^[+]?[0-9]{8,15}$')`);
  }

  async down(): Promise<void> {
    throw new Error('Team contact phone migration is forward-only');
  }
}
