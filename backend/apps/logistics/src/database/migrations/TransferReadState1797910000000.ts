import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TransferReadState1797910000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE transfer_read_state (
        user_id uuid NOT NULL,
        transfer_id uuid NOT NULL REFERENCES stock_transfer(id),
        seen_version integer NOT NULL CHECK (seen_version>0),
        PRIMARY KEY (user_id, transfer_id)
      );
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='c48_logistics_app') THEN
          GRANT SELECT,INSERT,UPDATE ON transfer_read_state TO c48_logistics_app;
        END IF;
      END $$`);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE transfer_read_state');
  }
}
