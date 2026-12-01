import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissionRouteRecovery1796774400000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER DOMAIN mission_status DROP CONSTRAINT mission_status_check;
      ALTER DOMAIN mission_status ADD CONSTRAINT mission_status_check CHECK(VALUE IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE','COMPLETED','PARTIALLY_COMPLETED','FAILED','DECLINED','CANCELLED'));
      ALTER TABLE mission ADD COLUMN route_state text NOT NULL DEFAULT 'READY' CHECK(route_state IN ('READY','QUEUED','COMPUTING','FAILED'));
      ALTER TABLE mission ADD COLUMN route_error text;
      ALTER TABLE mission ADD COLUMN route_revision int NOT NULL DEFAULT 1;
      ALTER TABLE mission ADD COLUMN route_claim_token uuid;
      ALTER TABLE mission ADD COLUMN route_claimed_at timestamptz;
      ALTER TABLE mission ADD COLUMN route_attempts int NOT NULL DEFAULT 0;
      ALTER TABLE mission ADD COLUMN route_retry_at timestamptz;
      CREATE INDEX mission_replan_queue_idx ON mission(route_state,route_retry_at) WHERE is_routed;
      ALTER TABLE mission_stop DROP CONSTRAINT mission_stop_mission_id_sequence_key;
      ALTER TABLE mission_stop ADD CONSTRAINT mission_stop_mission_id_sequence_key UNIQUE(mission_id,sequence) DEFERRABLE INITIALLY DEFERRED;
      CREATE TABLE mission_route_revision (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),mission_id uuid NOT NULL REFERENCES mission(id),
        revision int NOT NULL,plan jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(mission_id,revision)
      );
      GRANT SELECT,INSERT ON mission_route_revision TO c48_response_app;`);
  }
  async down(q: QueryRunner): Promise<void> {
    if ((await q.query("SELECT 1 FROM mission WHERE status='PARTIALLY_COMPLETED' OR route_revision>1 LIMIT 1")).length)
      throw new Error('Route recovery history must be preserved');
    await q.query(`DROP TABLE mission_route_revision;DROP INDEX mission_replan_queue_idx;
      ALTER TABLE mission DROP COLUMN route_state,DROP COLUMN route_error,DROP COLUMN route_revision,DROP COLUMN route_claim_token,DROP COLUMN route_claimed_at,DROP COLUMN route_attempts,DROP COLUMN route_retry_at;
      ALTER DOMAIN mission_status DROP CONSTRAINT mission_status_check;
      ALTER DOMAIN mission_status ADD CONSTRAINT mission_status_check CHECK(VALUE IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE','COMPLETED','FAILED','DECLINED','CANCELLED'));`);
  }
}
