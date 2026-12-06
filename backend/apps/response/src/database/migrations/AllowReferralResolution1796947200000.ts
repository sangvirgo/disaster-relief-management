import type { MigrationInterface, QueryRunner } from 'typeorm';

// Priority is required for dispatch. A human referral may resolve an untriaged SOS;
// service guards still require referral evidence, no active mission and settled goods.
export class AllowReferralResolution1796947200000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE assistance_request DROP CONSTRAINT triaged_has_priority');
    await q.query(`ALTER TABLE assistance_request ADD CONSTRAINT triaged_has_priority
      CHECK (status NOT IN ('TRIAGED','DISPATCHED','IN_PROGRESS') OR priority IS NOT NULL)`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE assistance_request DROP CONSTRAINT triaged_has_priority');
    await q.query(`ALTER TABLE assistance_request ADD CONSTRAINT triaged_has_priority
      CHECK (status NOT IN ('TRIAGED','DISPATCHED','IN_PROGRESS','RESOLVING','RESOLVED','CLOSED') OR priority IS NOT NULL)`);
  }
}
