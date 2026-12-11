-- Accounts for the APP teams in seed-central-demo-response.sql.
CREATE TEMP TABLE central_demo_leader ON COMMIT DROP AS
SELECT overlay(overlay(md5('c48-central-app-leader-' || code || '-' || slot) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid AS id,
       'doitruong_' || lower(code) || slot AS username,
       'Đội trưởng ' || place || ' ' || slot AS display_name
  FROM (VALUES ('DANANG', 'Đà Nẵng'), ('QBNH', 'Quảng Bình'), ('HATNH', 'Hà Tĩnh'),
               ('QNGA', 'Quảng Ngãi'), ('QNHN', 'Quy Nhơn'), ('HVE', 'Huế')) AS hub(code, place)
 CROSS JOIN generate_series(1, 2) AS slot;

INSERT INTO app_user (id, username, display_name, email, email_verified_at, password_hash, status, must_change_password)
SELECT id, username, display_name, username || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false
  FROM central_demo_leader
ON CONFLICT DO NOTHING;

INSERT INTO role_grant (user_id, role_code, scope_type)
SELECT demo.id, 'VOLUNTEER', 'SYSTEM'
  FROM central_demo_leader demo JOIN app_user u ON u.id=demo.id AND u.username=demo.username
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM central_demo_leader demo WHERE NOT EXISTS (
      SELECT 1 FROM app_user u JOIN role_grant g ON g.user_id=u.id
       WHERE u.id=demo.id AND u.username=demo.username AND u.status='ACTIVE'
         AND g.role_code='VOLUNTEER' AND g.scope_type='SYSTEM' AND g.revoked_at IS NULL
    )
  ) THEN
    RAISE EXCEPTION 'Central demo leader identity or grant conflict';
  END IF;
END
$$;
