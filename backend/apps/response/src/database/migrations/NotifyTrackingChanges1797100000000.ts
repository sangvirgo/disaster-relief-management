import type { MigrationInterface, QueryRunner } from 'typeorm';

export class NotifyTrackingChanges1797100000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    // NOTIFY is delivered only after commit. Identical payloads in one transaction coalesce.
    await runner.query(`
      CREATE FUNCTION notify_tracking_change() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        ids uuid[];
        item record;
      BEGIN
        IF TG_TABLE_NAME = 'assistance_request' THEN
          ids := ARRAY[NEW.id];
        ELSIF TG_TABLE_NAME = 'mission_event' THEN
          SELECT array_agg(request_id) INTO ids
            FROM mission_request_projection WHERE id = NEW.mission_id;
        ELSE
          ids := ARRAY[NEW.request_id];
        END IF;
        FOR item IN SELECT id, reporter_user_id FROM assistance_request WHERE id = ANY(ids) LOOP
          PERFORM pg_notify('reliva_tracking', 'request:' || item.id);
          IF item.reporter_user_id IS NOT NULL THEN
            PERFORM pg_notify('reliva_tracking', 'owner:' || item.reporter_user_id);
          END IF;
        END LOOP;
        RETURN NULL;
      END $$;
      CREATE TRIGGER tracking_request_insert AFTER INSERT ON assistance_request
        FOR EACH ROW EXECUTE FUNCTION notify_tracking_change();
      CREATE TRIGGER tracking_request_change AFTER UPDATE OF status, reporter_user_id ON assistance_request
        FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.reporter_user_id IS DISTINCT FROM NEW.reporter_user_id)
        EXECUTE FUNCTION notify_tracking_change();
      CREATE TRIGGER tracking_public_event AFTER INSERT ON request_event
        FOR EACH ROW WHEN (NEW.visibility = 'REPORTER') EXECUTE FUNCTION notify_tracking_change();
      CREATE TRIGGER tracking_mission_event AFTER INSERT ON mission_event
        FOR EACH ROW EXECUTE FUNCTION notify_tracking_change();
      CREATE TRIGGER tracking_stop_change AFTER UPDATE OF status ON mission_stop
        FOR EACH ROW WHEN (NEW.request_id IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status)
        EXECUTE FUNCTION notify_tracking_change();
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DROP TRIGGER tracking_stop_change ON mission_stop;
      DROP TRIGGER tracking_mission_event ON mission_event;
      DROP TRIGGER tracking_public_event ON request_event;
      DROP TRIGGER tracking_request_change ON assistance_request;
      DROP TRIGGER tracking_request_insert ON assistance_request;
      DROP FUNCTION notify_tracking_change();
    `);
  }
}
