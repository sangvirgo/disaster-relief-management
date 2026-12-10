-- Additive synthetic Identity fixtures. Existing account state is never reset by a repeat seed.

INSERT INTO app_user (id, username, display_name, email, email_verified_at, password_hash, status, must_change_password) VALUES
  ('00000000-0000-4000-8000-000000000112', 'vanhanh2', 'Quản lý vận hành 2', 'vanhanh2+' || substr(md5('00000000-0000-4000-8000-000000000112'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000126', 'vanhanh_hcm', 'Quản lý vận hành chiến dịch TP. Hồ Chí Minh', 'vanhanh_hcm+' || substr(md5('00000000-0000-4000-8000-000000000126'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000113', 'nguoidan3', 'Người dân 3', 'nguoidan3+' || substr(md5('00000000-0000-4000-8000-000000000113'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000114', 'doitruong3', 'Đội trưởng 3', 'doitruong3+' || substr(md5('00000000-0000-4000-8000-000000000114'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000115', 'thanhvien3', 'Thành viên đội 3', 'thanhvien3+' || substr(md5('00000000-0000-4000-8000-000000000115'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000116', 'doitruong4', 'Đội trưởng 4', 'doitruong4+' || substr(md5('00000000-0000-4000-8000-000000000116'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000117', 'thanhvien4', 'Thành viên đội 4', 'thanhvien4+' || substr(md5('00000000-0000-4000-8000-000000000117'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000118', 'dieuphoi2', 'Điều phối viên 2', 'dieuphoi2+' || substr(md5('00000000-0000-4000-8000-000000000118'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000119', 'doitruong5', 'Đội trưởng 5 · Cơ động Bắc', 'doitruong5+' || substr(md5('00000000-0000-4000-8000-000000000119'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000120', 'doitruong6', 'Đội trưởng 6 · Địa hình Bắc 1', 'doitruong6+' || substr(md5('00000000-0000-4000-8000-000000000120'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000121', 'doitruong7', 'Đội trưởng 7 · Địa hình Bắc 2', 'doitruong7+' || substr(md5('00000000-0000-4000-8000-000000000121'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000122', 'doitruong8', 'Đội trưởng 8 · Đa năng Bắc', 'doitruong8+' || substr(md5('00000000-0000-4000-8000-000000000122'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000123', 'tinhnguyen1', 'Tình nguyện viên chưa vào đội 1', 'tinhnguyen1+' || substr(md5('00000000-0000-4000-8000-000000000123'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000124', 'tinhnguyen2', 'Tình nguyện viên chưa vào đội 2', 'tinhnguyen2+' || substr(md5('00000000-0000-4000-8000-000000000124'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000127', 'doitruonghue', 'Đội trưởng Huế', 'doitruonghue+' || substr(md5('00000000-0000-4000-8000-000000000127'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000128', 'thanhvienhue', 'Thành viên Huế', 'thanhvienhue+' || substr(md5('00000000-0000-4000-8000-000000000128'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false),
  ('00000000-0000-4000-8000-000000000129', 'kiemduyet3', 'Người xác minh 3', 'kiemduyet3+' || substr(md5('00000000-0000-4000-8000-000000000129'), 1, 10) || '@example.test', now(), :'seed_password_hash', 'ACTIVE', false)
ON CONFLICT DO NOTHING;

INSERT INTO role_grant (user_id, role_code, scope_type, campaign_id)
SELECT fixture.user_id, fixture.role_code, fixture.scope_type, fixture.campaign_id
  FROM (VALUES
    ('00000000-0000-4000-8000-000000000112'::uuid, 'vanhanh2', 'OPERATIONS_MANAGER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000126'::uuid, 'vanhanh_hcm', 'OPERATIONS_MANAGER', 'CAMPAIGN', '00000000-0000-4000-8000-0000000000c3'::uuid),
    ('00000000-0000-4000-8000-000000000113'::uuid, 'nguoidan3', 'CITIZEN', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000113'::uuid, 'nguoidan3', 'REVIEWER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000114'::uuid, 'doitruong3', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000115'::uuid, 'thanhvien3', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000116'::uuid, 'doitruong4', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000117'::uuid, 'thanhvien4', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000118'::uuid, 'dieuphoi2', 'COORDINATOR', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000119'::uuid, 'doitruong5', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000120'::uuid, 'doitruong6', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000121'::uuid, 'doitruong7', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000122'::uuid, 'doitruong8', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000123'::uuid, 'tinhnguyen1', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000124'::uuid, 'tinhnguyen2', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000127'::uuid, 'doitruonghue', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000128'::uuid, 'thanhvienhue', 'VOLUNTEER', 'SYSTEM', NULL::uuid),
    ('00000000-0000-4000-8000-000000000129'::uuid, 'kiemduyet3', 'REVIEWER', 'SYSTEM', NULL::uuid)
  ) AS fixture(user_id, username, role_code, scope_type, campaign_id)
  JOIN app_user u ON u.id = fixture.user_id AND u.username::text = fixture.username
 WHERE NOT EXISTS (
   SELECT 1 FROM role_grant existing
    WHERE existing.user_id = fixture.user_id AND existing.role_code = fixture.role_code
      AND existing.scope_type = fixture.scope_type
      AND existing.campaign_id IS NOT DISTINCT FROM fixture.campaign_id
      AND existing.revoked_at IS NULL
 );
