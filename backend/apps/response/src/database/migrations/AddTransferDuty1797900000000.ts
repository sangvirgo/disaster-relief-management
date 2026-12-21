import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTransferDuty1797900000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE rescue_team ADD COLUMN transfer_duty_id uuid UNIQUE');
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE rescue_team DROP COLUMN transfer_duty_id');
  }
}
