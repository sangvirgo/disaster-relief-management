import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReplenishmentProposals1797930000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE replenishment_parameter (
        id smallint PRIMARY KEY CHECK (id=1),
        min_days smallint NOT NULL DEFAULT 7,
        max_days smallint NOT NULL DEFAULT 14,
        season_factor numeric(4,2) NOT NULL DEFAULT 1.50 CHECK (season_factor BETWEEN 1 AND 3),
        history_days smallint NOT NULL DEFAULT 30 CHECK (history_days=30),
        version integer NOT NULL DEFAULT 1 CHECK (version>0),
        updated_by uuid,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (min_days>=1 AND min_days<max_days AND max_days<=90)
      );
      INSERT INTO replenishment_parameter (id) VALUES (1);
      ALTER TABLE supply_gap ADD COLUMN plan jsonb CHECK (jsonb_typeof(plan)='object'),
        ADD COLUMN transfer_id uuid REFERENCES stock_transfer(id);
      ALTER TABLE stock_transfer ADD COLUMN supply_gap_id uuid UNIQUE REFERENCES supply_gap(id);
      ALTER TABLE stock_transfer_line
        DROP CONSTRAINT stock_transfer_line_quantity_check,
        DROP CONSTRAINT stock_transfer_line_team_quantity_check,
        ADD CONSTRAINT stock_transfer_line_quantity_check CHECK (quantity>0),
        ADD CONSTRAINT stock_transfer_line_team_quantity_check CHECK (team_quantity>=0);
      DO $$ DECLARE old_check text; BEGIN
        SELECT conname INTO STRICT old_check FROM pg_constraint
          WHERE conrelid='supply_gap'::regclass AND contype='c'
            AND pg_get_constraintdef(oid) LIKE '%ACCEPTED%drive_id IS NOT NULL%';
        EXECUTE format('ALTER TABLE supply_gap DROP CONSTRAINT %I', old_check);
      END $$;
      ALTER TABLE supply_gap ADD CONSTRAINT supply_gap_accepted_output_check CHECK (status<>'ACCEPTED' OR drive_id IS NOT NULL OR transfer_id IS NOT NULL);
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='c48_logistics_app') THEN
          GRANT SELECT,UPDATE ON replenishment_parameter TO c48_logistics_app;
        END IF;
      END $$;
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE supply_gap DROP CONSTRAINT supply_gap_accepted_output_check,
        ADD CONSTRAINT supply_gap_check1 CHECK (status<>'ACCEPTED' OR drive_id IS NOT NULL);
      ALTER TABLE stock_transfer_line
        DROP CONSTRAINT stock_transfer_line_quantity_check,
        DROP CONSTRAINT stock_transfer_line_team_quantity_check,
        ADD CONSTRAINT stock_transfer_line_quantity_check CHECK (quantity>0 AND quantity<=9999),
        ADD CONSTRAINT stock_transfer_line_team_quantity_check CHECK (team_quantity>=0 AND team_quantity<=9999);
      ALTER TABLE stock_transfer DROP COLUMN supply_gap_id;
      ALTER TABLE supply_gap DROP COLUMN transfer_id, DROP COLUMN plan;
      DROP TABLE replenishment_parameter;
    `);
  }
}
