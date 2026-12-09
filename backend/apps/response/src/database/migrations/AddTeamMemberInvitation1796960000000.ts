import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTeamMemberInvitation1796960000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE team_member_invitation (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        team_id uuid NOT NULL REFERENCES rescue_team(id) ON DELETE CASCADE,
        invitee_user_id uuid NOT NULL,
        invited_by_user_id uuid NOT NULL,
        status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','DECLINED','CANCELLED')),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        responded_at timestamptz
      );
      CREATE UNIQUE INDEX team_member_invitation_pending_uq
        ON team_member_invitation (team_id, invitee_user_id)
        WHERE status = 'PENDING';
      CREATE INDEX team_member_invitation_invitee_idx
        ON team_member_invitation (invitee_user_id, status, created_at DESC);
      GRANT SELECT, INSERT, UPDATE ON team_member_invitation TO c48_response_app;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX IF EXISTS team_member_invitation_invitee_idx;
      DROP INDEX IF EXISTS team_member_invitation_pending_uq;
      DROP TABLE IF EXISTS team_member_invitation;
    `);
  }
}
