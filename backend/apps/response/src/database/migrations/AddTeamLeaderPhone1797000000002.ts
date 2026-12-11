import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTeamLeaderPhone1797000000002 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE team_member ADD COLUMN leader_phone text
      CHECK (leader_phone ~ '^[+]?[0-9]{8,15}$')`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE team_member DROP COLUMN leader_phone');
  }
}
