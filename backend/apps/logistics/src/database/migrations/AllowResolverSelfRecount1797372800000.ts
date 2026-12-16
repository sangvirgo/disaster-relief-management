import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dispute recount simplification (user decision, 2026-12-16):
 * An independent reviewer who allows a dispute recount may also perform that recount.
 * Manual stock adjustments still require two distinct users (reviewed_by_user_id <> requested_by_user_id);
 * only dispute-recount adjustments (reason LIKE 'Đếm lại theo khiếu nại %') may share the same actor.
 */
export class AllowResolverSelfRecount1797372800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DO $$ DECLARE c record; BEGIN
      FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'stock_adjustment'::regclass AND contype = 'c'
                  AND pg_get_constraintdef(oid) ILIKE '%reviewed_by_user_id%'
                  AND pg_get_constraintdef(oid) ILIKE '%requested_by_user_id%' LOOP
        EXECUTE format('ALTER TABLE stock_adjustment DROP CONSTRAINT %I', c.conname);
      END LOOP;
    END $$`);
    await queryRunner.query(`ALTER TABLE stock_adjustment
      ADD CONSTRAINT stock_adjustment_reviewer_check
      CHECK (reviewed_by_user_id IS NULL OR reviewed_by_user_id <> requested_by_user_id OR reason LIKE 'Đếm lại theo khiếu nại %')`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE stock_adjustment DROP CONSTRAINT IF EXISTS stock_adjustment_reviewer_check');
    await queryRunner.query(`ALTER TABLE stock_adjustment
      ADD CONSTRAINT stock_adjustment_reviewer_check
      CHECK (reviewed_by_user_id IS NULL OR reviewed_by_user_id <> requested_by_user_id)`);
  }
}
