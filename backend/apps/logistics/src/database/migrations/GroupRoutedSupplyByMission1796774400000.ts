import type { MigrationInterface, QueryRunner } from 'typeorm';

export class GroupRoutedSupplyByMission1796774400000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE supply_request_target (
      supply_request_id uuid NOT NULL REFERENCES supply_request(id),
      request_id uuid NOT NULL,
      work_cycle int NOT NULL CHECK (work_cycle >= 1),
      delivered_at timestamptz,
      PRIMARY KEY (supply_request_id,request_id)
    )`);
    await q.query(`INSERT INTO supply_request_target (supply_request_id,request_id,work_cycle,delivered_at)
      SELECT id,request_id,work_cycle,delivered_at FROM supply_request WHERE routed_delivery`);
    await q.query(`ALTER TABLE supply_request_line DROP CONSTRAINT supply_request_line_pkey`);
    await q.query(`ALTER TABLE supply_request_line ADD CONSTRAINT supply_request_line_pkey PRIMARY KEY (supply_request_id,relief_need_id)`);
    await q.query(`ALTER TABLE supply_request ADD COLUMN grouped boolean NOT NULL DEFAULT false`);
    await q.query(`DROP INDEX supply_request_live_mission_uq`);
    await q.query(`CREATE UNIQUE INDEX supply_request_live_mission_uq ON supply_request(mission_id) WHERE status='READY' AND grouped`);
    await q.query(`CREATE UNIQUE INDEX supply_request_legacy_live_uq ON supply_request(mission_id,request_id,work_cycle) WHERE status='READY' AND NOT grouped`);
    await q.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='c48_logistics_app') THEN
        GRANT SELECT,INSERT,UPDATE ON supply_request_target TO c48_logistics_app;
      END IF;
    END $$`);
  }

  async down(q: QueryRunner): Promise<void> {
    const shared = await q.query(`SELECT 1 FROM supply_request WHERE grouped LIMIT 1`) as unknown[];
    if (shared.length) throw new Error('Grouped routed supply history must be retained');
    await q.query(`DROP INDEX supply_request_live_mission_uq`);
    await q.query(`DROP INDEX supply_request_legacy_live_uq`);
    await q.query(`CREATE UNIQUE INDEX supply_request_live_mission_uq ON supply_request(mission_id,request_id,work_cycle) WHERE status='READY'`);
    await q.query(`ALTER TABLE supply_request DROP COLUMN grouped`);
    await q.query(`ALTER TABLE supply_request_line DROP CONSTRAINT supply_request_line_pkey`);
    await q.query(`ALTER TABLE supply_request_line ADD CONSTRAINT supply_request_line_pkey PRIMARY KEY (supply_request_id,item_id)`);
    await q.query(`DROP TABLE supply_request_target`);
  }
}
