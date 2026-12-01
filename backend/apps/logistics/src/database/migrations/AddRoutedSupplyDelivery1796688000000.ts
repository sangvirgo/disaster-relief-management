import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddRoutedSupplyDelivery1796688000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE supply_request ADD COLUMN routed_delivery boolean NOT NULL DEFAULT false;
      ALTER TABLE supply_request ADD COLUMN delivered_at timestamptz;
      DROP INDEX supply_request_live_mission_uq;
      CREATE UNIQUE INDEX supply_request_live_mission_uq ON supply_request(mission_id,request_id,work_cycle) WHERE status='READY';`);
  }
  async down(q: QueryRunner) {
    const existing = (await q.query('SELECT 1 FROM supply_request WHERE routed_delivery LIMIT 1')) as unknown[];
    if (existing.length) throw new Error('Routed supply history must be retained');
    await q.query(`DROP INDEX supply_request_live_mission_uq; CREATE UNIQUE INDEX supply_request_live_mission_uq ON supply_request(mission_id) WHERE status='READY';
      ALTER TABLE supply_request DROP COLUMN delivered_at; ALTER TABLE supply_request DROP COLUMN routed_delivery;`);
  }
}
