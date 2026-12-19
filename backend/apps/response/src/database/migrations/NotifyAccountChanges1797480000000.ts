import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Route notifications after commit. The browser only sees a change signal. */
export class NotifyAccountChanges1797480000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE FUNCTION notify_account_change() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE recipient uuid;
      BEGIN
        IF TG_TABLE_NAME='notice' THEN
          PERFORM pg_notify('reliva_tracking','inbox:' || NEW.recipient_user_id);
        ELSE
          IF TG_TABLE_NAME='team_member_invitation' THEN
            PERFORM pg_notify('reliva_tracking','inbox:' || NEW.invited_by_user_id);
          ELSE
            PERFORM pg_notify('reliva_tracking','inbox:' || NEW.user_id);
          END IF;
          FOR recipient IN SELECT user_id FROM team_member WHERE team_id=NEW.team_id AND left_at IS NULL LOOP
            PERFORM pg_notify('reliva_tracking','inbox:' || recipient);
          END LOOP;
        END IF;
        RETURN NULL;
      END $$;
      CREATE TRIGGER account_notice AFTER INSERT OR UPDATE OF read_at,payload ON notice
        FOR EACH ROW EXECUTE FUNCTION notify_account_change();
      CREATE TRIGGER account_membership AFTER INSERT OR UPDATE OF left_at,member_role ON team_member
        FOR EACH ROW EXECUTE FUNCTION notify_account_change();
      CREATE TRIGGER account_invitation AFTER INSERT OR UPDATE OF status ON team_member_invitation
        FOR EACH ROW EXECUTE FUNCTION notify_account_change();
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DROP TRIGGER account_notice ON notice;
      DROP TRIGGER account_membership ON team_member;
      DROP TRIGGER account_invitation ON team_member_invitation;
      DROP FUNCTION notify_account_change();
    `);
  }
}
