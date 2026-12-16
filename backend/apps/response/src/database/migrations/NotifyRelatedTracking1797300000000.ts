import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Invalidate reporter snapshots after commit without exposing staff events or tracking codes. */
export class NotifyRelatedTracking1797300000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE FUNCTION notify_related_tracking() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE related_id uuid;
      BEGIN
        FOR related_id IN
          SELECT id FROM assistance_request
          WHERE id = NEW.split_from_request_id OR split_from_request_id = NEW.id
        LOOP
          PERFORM pg_notify('reliva_tracking', 'request:' || related_id);
        END LOOP;
        RETURN NULL;
      END $$;

      CREATE TRIGGER tracking_related_status AFTER UPDATE OF status ON assistance_request
        FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
        EXECUTE FUNCTION notify_related_tracking();

      -- A review changes approved facts without necessarily changing status.
      CREATE TRIGGER tracking_supplement_review AFTER INSERT ON request_event
        FOR EACH ROW WHEN (NEW.event_type = 'SUPPLEMENT_REVIEW' AND NEW.payload->>'decision' = 'ACCEPT')
        EXECUTE FUNCTION notify_tracking_change();
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DROP TRIGGER tracking_supplement_review ON request_event;
      DROP TRIGGER tracking_related_status ON assistance_request;
      DROP FUNCTION notify_related_tracking();
    `);
  }
}
