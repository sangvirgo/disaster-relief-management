import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dispute handling: a resolver unrelated to the receipt either closes a dispute or allows ONE recount (status
 * RECOUNT_ALLOWED); a single independent recount then resolves it. A donation can carry at most two disputes.
 */
export class AddDisputeRecount1796860800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE donation_dispute
      ADD COLUMN IF NOT EXISTS recount_allowed_by_user_id uuid,
      ADD COLUMN IF NOT EXISTS recount_allowed_at timestamptz,
      ADD COLUMN IF NOT EXISTS recount_matched boolean`);
    await queryRunner.query(`DO $$ DECLARE c record; BEGIN
      FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'donation_dispute'::regclass AND contype = 'c'
                  AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
        EXECUTE format('ALTER TABLE donation_dispute DROP CONSTRAINT %I', c.conname);
      END LOOP;
    END $$`);
    await queryRunner.query(`ALTER TABLE donation_dispute
      ADD CONSTRAINT donation_dispute_status_check CHECK (status IN ('OPEN','RECOUNT_ALLOWED','RESOLVED')),
      ADD CONSTRAINT donation_dispute_resolved_at_check CHECK ((status = 'RESOLVED') = (resolved_at IS NOT NULL)),
      ADD CONSTRAINT donation_dispute_resolved_note_check CHECK (status <> 'RESOLVED' OR (coalesce(btrim(resolution_note), '') <> '' AND resolved_by_user_id IS NOT NULL)),
      ADD CONSTRAINT donation_dispute_recount_check CHECK (status <> 'RECOUNT_ALLOWED' OR (recount_allowed_by_user_id IS NOT NULL AND recount_allowed_at IS NOT NULL))`);
    await queryRunner.query('DROP INDEX IF EXISTS dispute_open_idx');
    await queryRunner.query(`CREATE INDEX dispute_open_idx ON donation_dispute (opened_at, id) WHERE status IN ('OPEN','RECOUNT_ALLOWED')`);
    await queryRunner.query(`CREATE OR REPLACE FUNCTION check_dispute_limit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF (SELECT count(*) FROM donation_dispute WHERE delivery_id = NEW.delivery_id) >= 2 THEN
          RAISE EXCEPTION 'a donation can have at most 2 disputes' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END $$`);
    await queryRunner.query('DROP TRIGGER IF EXISTS donation_dispute_limit ON donation_dispute');
    await queryRunner.query('CREATE TRIGGER donation_dispute_limit BEFORE INSERT ON donation_dispute FOR EACH ROW EXECUTE FUNCTION check_dispute_limit()');
  }

  /** Best-effort rollback; fails while RECOUNT_ALLOWED rows exist. */
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS donation_dispute_limit ON donation_dispute');
    await queryRunner.query('DROP FUNCTION IF EXISTS check_dispute_limit()');
    await queryRunner.query(`UPDATE donation_dispute SET status = 'OPEN', recount_allowed_by_user_id = NULL, recount_allowed_at = NULL WHERE status = 'RECOUNT_ALLOWED'`);
    await queryRunner.query(`ALTER TABLE donation_dispute
      DROP CONSTRAINT IF EXISTS donation_dispute_recount_check, DROP CONSTRAINT IF EXISTS donation_dispute_resolved_note_check,
      DROP CONSTRAINT IF EXISTS donation_dispute_resolved_at_check, DROP CONSTRAINT IF EXISTS donation_dispute_status_check`);
    await queryRunner.query(`ALTER TABLE donation_dispute
      ADD CONSTRAINT donation_dispute_status_check CHECK (status IN ('OPEN','RESOLVED')),
      ADD CONSTRAINT donation_dispute_check CHECK ((status = 'OPEN') = (resolved_at IS NULL)),
      ADD CONSTRAINT donation_dispute_check1 CHECK (status <> 'RESOLVED' OR (coalesce(btrim(resolution_note), '') <> '' AND resolved_by_user_id IS NOT NULL))`);
    await queryRunner.query('ALTER TABLE donation_dispute DROP COLUMN IF EXISTS recount_matched, DROP COLUMN IF EXISTS recount_allowed_at, DROP COLUMN IF EXISTS recount_allowed_by_user_id');
    await queryRunner.query('DROP INDEX IF EXISTS dispute_open_idx');
    await queryRunner.query(`CREATE INDEX dispute_open_idx ON donation_dispute (opened_at, id) WHERE status = 'OPEN'`);
  }
}
