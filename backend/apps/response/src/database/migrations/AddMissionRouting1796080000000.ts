import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissionRouting1796080000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE mission ADD COLUMN is_routed boolean NOT NULL DEFAULT false;
      ALTER TABLE mission ADD COLUMN route_plan jsonb;
      CREATE TABLE mission_draft (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id uuid NOT NULL,
        campaign_id uuid NOT NULL REFERENCES campaign(id), anchor_request_id uuid NOT NULL REFERENCES assistance_request(id),
        team_id uuid NOT NULL REFERENCES rescue_team(id), input jsonb NOT NULL,
        status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','COMPUTING','READY','FAILED','OFFERED','CANCELLED')),
        version int NOT NULL DEFAULT 1, attempts int NOT NULL DEFAULT 0, claim_token uuid,
        claimed_at timestamptz, retry_at timestamptz, error_code text, route_plan jsonb,
        mission_id uuid UNIQUE REFERENCES mission(id), override_reason text,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX mission_draft_owner_idx ON mission_draft(owner_user_id,created_at DESC,id DESC);
      CREATE INDEX mission_draft_job_idx ON mission_draft(status,retry_at,created_at);
      CREATE TABLE mission_stop (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), mission_id uuid NOT NULL REFERENCES mission(id),
        sequence int NOT NULL CHECK(sequence BETWEEN 1 AND 6), kind text NOT NULL CHECK(kind IN ('SOS','WAREHOUSE')),
        request_id uuid REFERENCES assistance_request(id), work_cycle int, verification_revision uuid,
        warehouse_id uuid, location jsonb NOT NULL, priority text,
        status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','EN_ROUTE','ON_SCENE','COMPLETED','FAILED','CANCELLED')),
        outcome_note text, version int NOT NULL DEFAULT 1, completed_at timestamptz,
        UNIQUE(mission_id,sequence), UNIQUE(mission_id,request_id,work_cycle),
        FOREIGN KEY(verification_revision,request_id) REFERENCES request_event(id,request_id),
        CHECK ((kind='SOS' AND request_id IS NOT NULL AND work_cycle IS NOT NULL AND verification_revision IS NOT NULL)
          OR (kind='WAREHOUSE' AND warehouse_id IS NOT NULL AND request_id IS NULL))
      );
      CREATE INDEX mission_stop_request_idx ON mission_stop(request_id,work_cycle,mission_id);
      CREATE UNIQUE INDEX mission_stop_one_current_uq ON mission_stop(mission_id) WHERE status IN ('EN_ROUTE','ON_SCENE');
      ALTER TABLE mission_stop ADD CONSTRAINT mission_stop_identity_uq UNIQUE(id,mission_id);
      ALTER TABLE evidence_metadata ADD COLUMN mission_stop_id uuid;
      ALTER TABLE evidence_metadata ADD CONSTRAINT evidence_mission_stop_fk FOREIGN KEY(mission_stop_id,mission_id) REFERENCES mission_stop(id,mission_id);
      CREATE INDEX evidence_stop_idx ON evidence_metadata(mission_stop_id,created_at DESC,id DESC);
      CREATE TABLE mission_stop_event (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), mission_id uuid NOT NULL REFERENCES mission(id),
        stop_id uuid NOT NULL REFERENCES mission_stop(id), actor_user_id uuid NOT NULL,
        from_status text NOT NULL, to_status text NOT NULL, note text, recorded_basis text, reported_by text,
        occurred_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX mission_stop_event_idx ON mission_stop_event(stop_id,occurred_at,id);
      CREATE FUNCTION enforce_mission_stop_limit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM 1 FROM mission WHERE id=NEW.mission_id FOR UPDATE;
        IF NEW.kind='SOS' AND (SELECT count(*) FROM mission_stop WHERE mission_id=NEW.mission_id AND kind='SOS')>=5
        THEN RAISE EXCEPTION 'mission stop limit' USING ERRCODE='23514'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER mission_stop_limit BEFORE INSERT ON mission_stop FOR EACH ROW EXECUTE FUNCTION enforce_mission_stop_limit();
      CREATE VIEW mission_request_projection AS
      SELECT m.id,coalesce(s.request_id,m.request_id) AS request_id,m.team_id,coalesce(s.work_cycle,m.work_cycle) AS work_cycle,
        (CASE WHEN s.status IN ('COMPLETED','FAILED','CANCELLED') THEN s.status
          WHEN s.status IN ('EN_ROUTE','ON_SCENE') THEN s.status WHEN s.id IS NOT NULL AND m.status IN ('EN_ROUTE','ON_SCENE') THEN 'ACCEPTED' ELSE m.status END)::mission_status AS status,
        m.mission_kind,m.distribution_id,m.coordinator_user_id,m.suggested_team_id,m.override_reason,
        coalesce(s.verification_revision,m.verification_revision) AS verification_revision,
        m.created_at,CASE WHEN s.id IS NULL THEN m.version ELSE s.version END AS version,
        m.is_routed,s.id AS stop_id,s.outcome_note AS stop_outcome_note,m.status AS parent_status
      FROM mission m LEFT JOIN mission_stop s ON s.mission_id=m.id AND m.is_routed AND s.kind='SOS';
      GRANT SELECT ON mission_request_projection,mission_draft,mission_stop,mission_stop_event TO c48_response_app;
      GRANT INSERT,UPDATE ON mission_draft,mission_stop TO c48_response_app;
      GRANT INSERT ON mission_stop_event TO c48_response_app;`);
  }
  async down(q: QueryRunner): Promise<void> {
    const rows = (await q.query('SELECT 1 FROM mission WHERE is_routed LIMIT 1')) as unknown[];
    if (rows.length) throw new Error('Cannot remove mission routing while routed mission history exists');
    await q.query(`ALTER TABLE evidence_metadata DROP COLUMN mission_stop_id; DROP VIEW mission_request_projection; DROP TABLE mission_stop_event; DROP TABLE mission_stop;
      DROP FUNCTION enforce_mission_stop_limit(); DROP TABLE mission_draft;
      ALTER TABLE mission DROP COLUMN route_plan; ALTER TABLE mission DROP COLUMN is_routed;`);
  }
}
