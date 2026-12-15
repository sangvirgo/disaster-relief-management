import type { MigrationInterface, QueryRunner } from 'typeorm';

// Rescue and relief are separate flows (2026-12-15). A citizen may still tick both needs; when a coordinator verifies
// such an SOS, the relief part is split into its own child SOS that points back here. The rule is enforced by the
// application rather than a CHECK so that requests and COMBINED missions created before this change keep working.
export class AddRequestSplit1797200000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE assistance_request
      ADD COLUMN split_from_request_id uuid REFERENCES assistance_request(id),
      ADD CONSTRAINT request_no_self_split CHECK (split_from_request_id IS NULL OR split_from_request_id <> id)`);
    await runner.query(`CREATE INDEX request_split_from_idx ON assistance_request (split_from_request_id)
      WHERE split_from_request_id IS NOT NULL`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP INDEX IF EXISTS request_split_from_idx');
    await runner.query('ALTER TABLE assistance_request DROP CONSTRAINT IF EXISTS request_no_self_split');
    await runner.query('ALTER TABLE assistance_request DROP COLUMN IF EXISTS split_from_request_id');
  }
}
