import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTransfers1797900000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE SEQUENCE transfer_number MAXVALUE 999999999999;
      CREATE TABLE stock_transfer (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code text UNIQUE NOT NULL DEFAULT 'DC-' || to_char(nextval('transfer_number'), 'FM999999000000'),
        destination_warehouse_id uuid NOT NULL REFERENCES warehouse(id),
        source_warehouse_id uuid REFERENCES warehouse(id),
        CHECK (source_warehouse_id <> destination_warehouse_id),
        status text NOT NULL DEFAULT 'REQUESTED' CHECK(status IN
         ('REQUESTED','SELECTED','RESERVED','ASSIGNED','ACCEPTED','PICKED_UP','IN_TRANSIT',
          'ARRIVED','RECEIVED','DISCREPANCY','RECONCILED','CANCELLED')),
        team_id uuid, team jsonb, carrier_name text, contact text, reference text,
        CHECK ((team IS NULL) = (team_id IS NULL) AND num_nonnulls(team_id,carrier_name)<=1),
        note text, reason text, version integer NOT NULL DEFAULT 1,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL, issued_by uuid, dispatched_by uuid, received_by uuid,
        CHECK (dispatched_by <> received_by)
      );
      CREATE INDEX transfer_dest_idx ON stock_transfer(destination_warehouse_id, created_at DESC,id);
      CREATE INDEX transfer_source_idx ON stock_transfer(source_warehouse_id, created_at DESC,id);
      CREATE INDEX transfer_team_idx ON stock_transfer(team_id, created_at DESC,id);
      CREATE TABLE stock_transfer_line (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        transfer_id uuid NOT NULL REFERENCES stock_transfer(id), item_id uuid NOT NULL REFERENCES item(id),
        quantity numeric(18,3) NOT NULL CHECK(quantity>0 AND quantity<=9999),
        issued_quantity numeric(18,3) CHECK(issued_quantity>0 AND issued_quantity<=quantity),
        team_quantity numeric(18,3) CHECK(team_quantity>=0 AND team_quantity<=9999),
        received_quantity numeric(18,3) CHECK(received_quantity>=0),
        damaged_quantity numeric(18,3) CHECK(damaged_quantity>=0),
        lost_quantity numeric(18,3) CHECK(lost_quantity>=0),
        UNIQUE(transfer_id,item_id),
        CHECK(num_nonnulls(received_quantity,damaged_quantity,lost_quantity)=0 OR
          (num_nonnulls(received_quantity,damaged_quantity,lost_quantity,issued_quantity)=4 AND
           received_quantity+damaged_quantity+lost_quantity=issued_quantity))
      );
      CREATE TABLE transfer_release (
        transfer_id uuid PRIMARY KEY REFERENCES stock_transfer(id), team_id uuid NOT NULL
      );
      ALTER TABLE stock_movement ADD COLUMN transfer_line_id uuid REFERENCES stock_transfer_line(id);
      CREATE UNIQUE INDEX movement_transfer_once ON stock_movement(transfer_line_id,movement_type)
        WHERE transfer_line_id IS NOT NULL;

      -- Preserve the live commitment, receipt, return and adjustment predicates verbatim.
      DO $$ DECLARE c record; extra text;
      BEGIN
        FOR c IN SELECT conname,pg_get_expr(conbin,conrelid) AS expr FROM pg_constraint
          WHERE conrelid='stock_movement'::regclass AND conname IN
            ('movement_source','movement_shape','stock_movement_movement_type_check')
        LOOP
          IF c.conname='movement_source' THEN
            c.expr := 'transfer_line_id IS NULL AND (' || c.expr || ')';
            extra := 'transfer_line_id IS NOT NULL AND num_nonnulls(receipt_id,commitment_id,adjustment_id,supply_return_id)=0
                      AND movement_type IN (''RESERVE'',''RELEASE'',''TRANSFER_IN'',''TRANSFER_OUT'')';
          ELSIF c.conname='movement_shape' THEN
            extra := '(movement_type=''TRANSFER_OUT'' AND delta_on_hand<0 AND delta_reserved=delta_on_hand)
                   OR (movement_type=''TRANSFER_IN'' AND delta_on_hand>0 AND delta_reserved=0)';
          ELSE
            extra := 'movement_type IN (''TRANSFER_IN'',''TRANSFER_OUT'')';
          END IF;
          EXECUTE format('ALTER TABLE stock_movement DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK ((%s) OR (%s))',
                         c.conname,c.conname,c.expr,extra);
        END LOOP;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='c48_logistics_app') THEN
          GRANT SELECT, INSERT, UPDATE ON stock_transfer,stock_transfer_line TO c48_logistics_app;
          GRANT SELECT, INSERT, DELETE ON transfer_release TO c48_logistics_app;
          GRANT USAGE ON SEQUENCE transfer_number TO c48_logistics_app;
        END IF;
      END $$`);
  }

  async down(): Promise<void> {
    throw new Error('Transfer history is append-only. Use a forward migration.');
  }
}
