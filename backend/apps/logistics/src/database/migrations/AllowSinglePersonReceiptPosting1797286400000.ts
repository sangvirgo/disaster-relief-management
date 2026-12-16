import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Single-person donation receipt inspection (user decision, 2026-12-16):
 * Counting a receipt posts accepted goods to stock immediately without requiring a separate
 * second-person approval in receipt_review. Dispute resolution and independent recounts remain
 * protected by involvedInDeliverySql and stock_adjustment two-person guards.
 */
export class AllowSinglePersonReceiptPosting1797286400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE OR REPLACE FUNCTION check_receipt_posting() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE cur int;
      BEGIN
        IF NEW.movement_type NOT IN ('RECEIPT','RECEIPT_HELD_RELEASE') THEN RETURN NEW; END IF;
        SELECT max(revision) INTO cur FROM receipt_count WHERE receipt_id = NEW.receipt_id;
        IF cur IS NULL THEN
          RAISE EXCEPTION 'receipt has no count revision' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END $$`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE OR REPLACE FUNCTION check_receipt_posting() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE d uuid; cur int; decl int;
      BEGIN
        IF NEW.movement_type NOT IN ('RECEIPT','RECEIPT_HELD_RELEASE') THEN RETURN NEW; END IF;
        SELECT delivery_id INTO d FROM donation_receipt WHERE id = NEW.receipt_id;
        SELECT max(revision) INTO cur FROM receipt_count WHERE receipt_id = NEW.receipt_id;
        SELECT max(revision) INTO decl FROM donation_declaration WHERE delivery_id = d;
        IF cur IS NULL OR NOT EXISTS (SELECT 1 FROM receipt_review WHERE receipt_id = NEW.receipt_id AND decision = 'APPROVE' AND count_revision = cur AND declaration_revision = decl) THEN
          RAISE EXCEPTION 'receipt has no APPROVE review on its current count and declaration revisions' USING ERRCODE = 'check_violation';
        END IF;
        IF EXISTS (SELECT 1 FROM receipt_count WHERE receipt_id = NEW.receipt_id AND counted_by_user_id = NEW.actor_user_id) THEN
          RAISE EXCEPTION 'the poster counted this receipt' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END $$`);
  }
}
