import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TransferHandover1797940000000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      -- Earlier local handover builds already created this table. Preserve active challenges.
      CREATE TABLE IF NOT EXISTS transfer_handover (
        transfer_id uuid PRIMARY KEY REFERENCES stock_transfer(id),
        nonce uuid NOT NULL DEFAULT gen_random_uuid(),
        failures smallint NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 5),
        locked_until timestamptz
      );
      -- Preserve trips already in progress. Their public slip identifiers cannot authorize handover.
      INSERT INTO transfer_handover(transfer_id)
        SELECT id FROM stock_transfer WHERE status IN ('ACCEPTED','PICKED_UP','IN_TRANSIT','ARRIVED')
        ON CONFLICT (transfer_id) DO NOTHING;
      GRANT SELECT,INSERT,UPDATE,DELETE ON transfer_handover TO c48_logistics_app;
    `);
  }
  async down(db: QueryRunner): Promise<void> {
    await db.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM transfer_handover) THEN RAISE EXCEPTION 'Active transfer handovers'; END IF;
    END $$; DROP TABLE transfer_handover`);
  }
}
