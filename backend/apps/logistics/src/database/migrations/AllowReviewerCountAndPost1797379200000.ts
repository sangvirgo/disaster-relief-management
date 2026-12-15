import { MigrationInterface, QueryRunner } from 'typeorm';

const directPosting = `
  IF NEW.movement_type = 'RECEIPT' AND decl IS NOT NULL AND EXISTS (
    SELECT 1
      FROM donation_receipt r
      JOIN donation_delivery dd ON dd.id = r.delivery_id
      JOIN receipt_count rc ON rc.receipt_id = r.id AND rc.revision = cur
      JOIN receipt_count_line line ON line.receipt_id = rc.receipt_id AND line.revision = rc.revision
      JOIN stock_balance balance ON balance.id = NEW.balance_id
        AND balance.item_id = line.item_id AND balance.warehouse_id = r.warehouse_id
     WHERE r.id = NEW.receipt_id AND dd.status IN ('COUNTING', 'PENDING_REVIEW')
       AND rc.posted_on_count AND rc.counted_by_user_id = NEW.actor_user_id
       AND line.accepted_quantity = NEW.delta_on_hand
       AND NEW.operation_ref = 'RCPT:' || r.id::text || ':' || line.item_id::text
  ) THEN RETURN NEW; END IF;`;

function postingGuard(direct: string): string {
  return `CREATE OR REPLACE FUNCTION check_receipt_posting() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d uuid; cur int; decl int;
BEGIN
  IF NEW.movement_type NOT IN ('RECEIPT','RECEIPT_HELD_RELEASE') THEN RETURN NEW; END IF;
  SELECT delivery_id INTO d FROM donation_receipt WHERE id = NEW.receipt_id;
  SELECT max(revision) INTO cur FROM receipt_count WHERE receipt_id = NEW.receipt_id;
  SELECT max(revision) INTO decl FROM donation_declaration WHERE delivery_id = d;
  ${direct}
  IF cur IS NULL OR NOT EXISTS (SELECT 1 FROM receipt_review WHERE receipt_id = NEW.receipt_id AND decision = 'APPROVE' AND count_revision = cur AND declaration_revision = decl) THEN
    RAISE EXCEPTION 'receipt has no APPROVE review on its current count and declaration revisions' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM receipt_count WHERE receipt_id = NEW.receipt_id AND counted_by_user_id = NEW.actor_user_id) THEN
    RAISE EXCEPTION 'the poster counted this receipt' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$`;
}

export class AllowReviewerCountAndPost1797379200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE receipt_count ADD COLUMN posted_on_count boolean NOT NULL DEFAULT false');
    await queryRunner.query(postingGuard(directPosting));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(postingGuard(''));
    await queryRunner.query('ALTER TABLE receipt_count DROP COLUMN posted_on_count');
  }
}
