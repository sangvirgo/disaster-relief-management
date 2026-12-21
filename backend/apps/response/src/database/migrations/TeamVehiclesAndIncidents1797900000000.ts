import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TeamVehiclesAndIncidents1797900000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE rescue_team ADD COLUMN extra_plates varchar(20)[] NOT NULL DEFAULT '{}'
      CHECK (cardinality(extra_plates) <= 49 AND (vehicle_plate IS NOT NULL OR cardinality(extra_plates)=0));
      ALTER TABLE assistance_request ADD COLUMN reported_incident varchar(60);
      ALTER TABLE incident_category ADD COLUMN catalog_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
        ADD COLUMN version integer NOT NULL DEFAULT 1;
      GRANT SELECT, INSERT, UPDATE ON incident_category TO c48_response_app;`);
  }

  async down(): Promise<void> {
    throw new Error('Team vehicles and incident catalog migration is forward-only');
  }
}
