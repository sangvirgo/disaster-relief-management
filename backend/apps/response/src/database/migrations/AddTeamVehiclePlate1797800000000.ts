import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTeamVehiclePlate1797800000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE rescue_team ADD COLUMN vehicle_plate varchar(20)
      CHECK (vehicle_plate ~ '^[A-Z0-9][A-Z0-9 .-]*[A-Z0-9]$' AND vehicle_plate ~ '[0-9]')`);
  }

  async down(): Promise<void> {
    throw new Error('Team vehicle plate migration is forward-only');
  }
}
