-- Local fixtures only. An existing or revoked account never receives a new grant.
WITH fixture(id, username, display_name, warehouse_id) AS (VALUES
  ('00000000-0000-4000-8000-0000000b9401'::uuid,'thukho_hangbac','Thủ kho Hàng Bạc','00000000-0000-4000-8000-0000000b9101'::uuid),
  ('00000000-0000-4000-8000-0000000a4c05'::uuid,'thukho_vungdn','Thủ kho vùng Đà Nẵng','00000000-0000-4000-8000-0000000a2c05'::uuid),
  ('00000000-0000-4000-8000-0000000a4e01'::uuid,'thukho_dn','Thủ kho Đà Nẵng','00000000-0000-4000-8000-0000000a2e01'::uuid),
  ('00000000-0000-4000-8000-0000000a4e06'::uuid,'thukho_hue','Thủ kho Huế','00000000-0000-4000-8000-0000000a2e06'::uuid)
), created AS (
  INSERT INTO app_user (id,username,display_name,email,email_verified_at,password_hash,status,must_change_password)
  SELECT id,username,display_name,username || '@example.test',now(),:'seed_password_hash','ACTIVE',false FROM fixture
  ON CONFLICT DO NOTHING RETURNING id
)
INSERT INTO role_grant (user_id,role_code,scope_type,warehouse_id)
SELECT id,'WAREHOUSE_STAFF','WAREHOUSE',warehouse_id FROM created JOIN fixture USING (id);
