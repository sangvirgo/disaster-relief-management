import type { MigrationInterface, QueryRunner } from 'typeorm';

export class IntakeDispatchCode1797400000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE assistance_request ADD COLUMN dispatch_code text UNIQUE`);
    await runner.query(`CREATE UNIQUE INDEX one_intake_child ON assistance_request(split_from_request_id)
      WHERE dispatch_code IS NOT NULL AND split_from_request_id IS NOT NULL`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE assistance_request DROP COLUMN dispatch_code');
  }
}
