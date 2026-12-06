import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A team requests return of undelivered routed goods; warehouse staff confirm the physical full return. */
export class AddRoutedSupplyReturn1796860800000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE commitment ADD COLUMN returned_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0);
      ALTER TABLE commitment DROP CONSTRAINT commitment_delivered_within_issued;
      ALTER TABLE commitment ADD CONSTRAINT commitment_settled_within_issued
        CHECK (delivered_quantity + returned_quantity <= issued_quantity)`);
    await q.query(`CREATE TABLE supply_return (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      supply_request_id uuid NOT NULL REFERENCES supply_request(id),
      request_id uuid NOT NULL,
      status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','CONFIRMED')),
      requested_by uuid NOT NULL,
      requested_at timestamptz NOT NULL DEFAULT now(),
      reason text NOT NULL CHECK (btrim(reason) <> ''),
      confirmed_by uuid,
      confirmed_at timestamptz,
      version int NOT NULL DEFAULT 1 CHECK (version >= 1),
      UNIQUE (supply_request_id,request_id),
      CHECK ((status='CONFIRMED') = (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)),
      CHECK (confirmed_by IS NULL OR confirmed_by <> requested_by)
    );
    CREATE INDEX supply_return_queue_idx ON supply_return(status,requested_at,id)`);
    await q.query(`ALTER TABLE stock_movement ADD COLUMN supply_return_id uuid REFERENCES supply_return(id);
      ALTER TABLE stock_movement DROP CONSTRAINT stock_movement_movement_type_check;
      ALTER TABLE stock_movement DROP CONSTRAINT movement_shape;
      ALTER TABLE stock_movement DROP CONSTRAINT movement_source;
      ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_movement_type_check
        CHECK (movement_type IN ('OPENING','RECEIPT','RECEIPT_HELD_RELEASE','RESERVE','RELEASE','ISSUE','RETURN','ADJUSTMENT'));
      ALTER TABLE stock_movement ADD CONSTRAINT movement_shape CHECK (
        (movement_type IN ('OPENING','RECEIPT','RECEIPT_HELD_RELEASE','RETURN') AND delta_on_hand > 0 AND delta_reserved = 0) OR
        (movement_type = 'RESERVE' AND delta_on_hand = 0 AND delta_reserved > 0) OR
        (movement_type = 'RELEASE' AND delta_on_hand = 0 AND delta_reserved < 0) OR
        (movement_type = 'ISSUE' AND delta_on_hand < 0 AND delta_reserved = delta_on_hand) OR
        (movement_type = 'ADJUSTMENT' AND delta_on_hand <> 0 AND delta_reserved = 0));
      ALTER TABLE stock_movement ADD CONSTRAINT movement_source CHECK (
        (movement_type IN ('RESERVE','RELEASE','ISSUE') AND commitment_id IS NOT NULL AND receipt_id IS NULL AND adjustment_id IS NULL AND supply_return_id IS NULL) OR
        (movement_type='RETURN' AND commitment_id IS NOT NULL AND supply_return_id IS NOT NULL AND receipt_id IS NULL AND adjustment_id IS NULL) OR
        (movement_type IN ('RECEIPT','RECEIPT_HELD_RELEASE') AND receipt_id IS NOT NULL AND commitment_id IS NULL AND adjustment_id IS NULL AND supply_return_id IS NULL) OR
        (movement_type='ADJUSTMENT' AND adjustment_id IS NOT NULL AND receipt_id IS NULL AND commitment_id IS NULL AND supply_return_id IS NULL) OR
        (movement_type='OPENING' AND num_nonnulls(receipt_id,commitment_id,adjustment_id,supply_return_id)=0));
      CREATE UNIQUE INDEX stock_return_once_uq ON stock_movement(supply_return_id,commitment_id) WHERE movement_type='RETURN'`);
    await q.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='c48_logistics_app') THEN
        GRANT SELECT,INSERT,UPDATE ON supply_return TO c48_logistics_app;
      END IF;
    END $$`);
  }

  async down(q: QueryRunner): Promise<void> {
    const records = await q.query('SELECT 1 FROM supply_return LIMIT 1') as unknown[];
    if (records.length) throw new Error('Supply return history must be retained');
    await q.query(`DROP INDEX stock_return_once_uq;
      ALTER TABLE stock_movement DROP CONSTRAINT movement_source;
      ALTER TABLE stock_movement DROP CONSTRAINT movement_shape;
      ALTER TABLE stock_movement DROP CONSTRAINT stock_movement_movement_type_check;
      ALTER TABLE stock_movement DROP COLUMN supply_return_id;
      ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_movement_type_check
        CHECK (movement_type IN ('OPENING','RECEIPT','RECEIPT_HELD_RELEASE','RESERVE','RELEASE','ISSUE','ADJUSTMENT'));
      ALTER TABLE stock_movement ADD CONSTRAINT movement_shape CHECK (
        (movement_type IN ('OPENING','RECEIPT','RECEIPT_HELD_RELEASE') AND delta_on_hand > 0 AND delta_reserved = 0) OR
        (movement_type='RESERVE' AND delta_on_hand=0 AND delta_reserved>0) OR
        (movement_type='RELEASE' AND delta_on_hand=0 AND delta_reserved<0) OR
        (movement_type='ISSUE' AND delta_on_hand<0 AND delta_reserved=delta_on_hand) OR
        (movement_type='ADJUSTMENT' AND delta_on_hand<>0 AND delta_reserved=0));
      ALTER TABLE stock_movement ADD CONSTRAINT movement_source CHECK (
        (movement_type IN ('RESERVE','RELEASE','ISSUE') AND commitment_id IS NOT NULL AND receipt_id IS NULL AND adjustment_id IS NULL) OR
        (movement_type IN ('RECEIPT','RECEIPT_HELD_RELEASE') AND receipt_id IS NOT NULL AND commitment_id IS NULL AND adjustment_id IS NULL) OR
        (movement_type='ADJUSTMENT' AND adjustment_id IS NOT NULL AND receipt_id IS NULL AND commitment_id IS NULL) OR
        (movement_type='OPENING' AND num_nonnulls(receipt_id,commitment_id,adjustment_id)=0));
      DROP TABLE supply_return;
      ALTER TABLE commitment DROP CONSTRAINT commitment_settled_within_issued;
      ALTER TABLE commitment DROP COLUMN returned_quantity;
      ALTER TABLE commitment ADD CONSTRAINT commitment_delivered_within_issued CHECK (delivered_quantity<=issued_quantity)`);
  }
}
