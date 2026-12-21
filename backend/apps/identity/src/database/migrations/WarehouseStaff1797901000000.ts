import { MigrationInterface, QueryRunner } from 'typeorm';

// Warehouse IDs are opaque Logistics references. role_grant_live_uq limits a user to one live warehouse.
export class WarehouseStaff1797901000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE role_grant
        ADD COLUMN warehouse_id uuid,
        DROP CONSTRAINT role_grant_role_code_check,
        DROP CONSTRAINT role_grant_scope_type_check,
        DROP CONSTRAINT role_scope,
        DROP CONSTRAINT scope_shape;
      ALTER TABLE role_grant
        ADD CONSTRAINT role_grant_role_code_check CHECK (role_code IN ('CITIZEN','VOLUNTEER','ADMIN','OPERATIONS_MANAGER','REVIEWER','COORDINATOR','WAREHOUSE_STAFF')),
        ADD CONSTRAINT role_grant_scope_type_check CHECK (scope_type IN ('SYSTEM','CAMPAIGN','WAREHOUSE')),
        ADD CONSTRAINT role_scope CHECK (
          (role_code = 'WAREHOUSE_STAFF' AND scope_type = 'WAREHOUSE') OR
          (role_code IN ('ADMIN','CITIZEN','VOLUNTEER') AND scope_type = 'SYSTEM') OR
          (role_code IN ('REVIEWER','OPERATIONS_MANAGER','COORDINATOR') AND scope_type IN ('SYSTEM','CAMPAIGN'))),
        ADD CONSTRAINT scope_shape CHECK (
          (scope_type = 'WAREHOUSE' AND warehouse_id IS NOT NULL AND campaign_id IS NULL) OR
          (scope_type = 'SYSTEM' AND warehouse_id IS NULL AND campaign_id IS NULL) OR
          (scope_type = 'CAMPAIGN' AND warehouse_id IS NULL AND (campaign_id IS NOT NULL OR role_code = 'COORDINATOR')))
    `);
  }

  async down(): Promise<void> {
    throw new Error('Warehouse grant audit records require a forward migration.');
  }
}
