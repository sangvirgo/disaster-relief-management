-- Wider relief goods catalog for c48_logistics (2026-12-19). Synthetic records only; additive and idempotent.
-- The base seeds hold rice, noodles, water, first aid, bandages, blankets and nets. This file adds the other goods people ask for
-- after floods and storms (ready food, infant milk, water purification, oral rehydration, hygiene, clothing, tarpaulins,
-- torches and life jackets), with aliases for need matching, a norm per new category (not in the default bundle) and opening
-- stock in every demo warehouse. Item ids a1020..a1036; operation refs OPEN:GOODS:<warehouse>:<item>.
-- Aliases are matched as whole words after the accents are removed, so short ones that collide with everyday words
-- ("tã" = "ta", "nồi" = "nói", "bạt" = "bát", "đèn") are left out, and no alias is shared by two items.

INSERT INTO unit (code, display_name, scale) VALUES
  ('HOP', 'hộp', 0), ('LON', 'lon', 0), ('BO', 'bộ', 0), ('TAM', 'tấm', 0)
ON CONFLICT DO NOTHING;

INSERT INTO item_type (code, display_name) VALUES
  ('SUA_TRE_EM', 'Sữa và dinh dưỡng trẻ em'),
  ('VE_SINH',    'Vệ sinh cá nhân'),
  ('QUAN_AO',    'Quần áo'),
  ('DO_DUNG',    'Đồ dùng thiết yếu')
ON CONFLICT DO NOTHING;

-- returnable=false: consumed or handed out for good; true: equipment that may come back to stock.
INSERT INTO item (id, item_type_code, unit_code, name, returnable, aliases)
SELECT fixture.id, fixture.item_type_code, fixture.unit_code, fixture.name, fixture.returnable, fixture.aliases
  FROM (VALUES
    ('00000000-0000-4000-8000-0000000a1020'::uuid, 'LUONG_THUC', 'GOI', 'Lương khô', false, ARRAY['lương khô','bánh lương khô']::text[]),
    ('00000000-0000-4000-8000-0000000a1021'::uuid, 'LUONG_THUC', 'LON', 'Cá hộp', false, ARRAY['cá hộp','đồ hộp','thịt hộp']::text[]),
    ('00000000-0000-4000-8000-0000000a1022'::uuid, 'LUONG_THUC', 'GOI', 'Cháo ăn liền', false, ARRAY['cháo gói','cháo ăn liền']::text[]),
    ('00000000-0000-4000-8000-0000000a1023'::uuid, 'SUA_TRE_EM', 'HOP', 'Sữa bột trẻ em', false,
       ARRAY['sữa bột','sữa công thức','sữa cho trẻ','sữa cho bé','sữa trẻ em']::text[]),
    ('00000000-0000-4000-8000-0000000a1024'::uuid, 'SUA_TRE_EM', 'HOP', 'Sữa hộp tiệt trùng', false, ARRAY['sữa hộp','sữa tươi']::text[]),
    ('00000000-0000-4000-8000-0000000a1025'::uuid, 'NUOC_UONG', 'GOI', 'Viên lọc nước', false,
       ARRAY['viên lọc nước','cloramin','viên khử trùng nước']::text[]),
    ('00000000-0000-4000-8000-0000000a1026'::uuid, 'Y_TE', 'GOI', 'Oresol bù nước', false, ARRAY['oresol','ors','bù nước']::text[]),
    ('00000000-0000-4000-8000-0000000a1027'::uuid, 'Y_TE', 'HOP', 'Thuốc hạ sốt', false, ARRAY['thuốc hạ sốt','hạ sốt','paracetamol']::text[]),
    ('00000000-0000-4000-8000-0000000a1028'::uuid, 'Y_TE', 'HOP', 'Khẩu trang y tế', false, ARRAY['khẩu trang']::text[]),
    ('00000000-0000-4000-8000-0000000a1029'::uuid, 'VE_SINH', 'BO', 'Bộ vệ sinh cá nhân', false,
       ARRAY['đồ vệ sinh','vệ sinh cá nhân','xà phòng','kem đánh răng','bàn chải']::text[]),
    ('00000000-0000-4000-8000-0000000a102a'::uuid, 'VE_SINH', 'GOI', 'Băng vệ sinh', false, ARRAY['băng vệ sinh']::text[]),
    ('00000000-0000-4000-8000-0000000a102b'::uuid, 'VE_SINH', 'GOI', 'Tã giấy trẻ em', false, ARRAY['tã giấy','tã trẻ em','bỉm']::text[]),
    ('00000000-0000-4000-8000-0000000a102c'::uuid, 'QUAN_AO', 'BO', 'Quần áo người lớn', false, ARRAY['quần áo','áo quần','đồ mặc']::text[]),
    ('00000000-0000-4000-8000-0000000a102d'::uuid, 'QUAN_AO', 'BO', 'Quần áo trẻ em', false, ARRAY['quần áo trẻ em','đồ trẻ em']::text[]),
    ('00000000-0000-4000-8000-0000000a102e'::uuid, 'QUAN_AO', 'CAI', 'Áo mưa', false, ARRAY['áo mưa']::text[]),
    ('00000000-0000-4000-8000-0000000a102f'::uuid, 'QUAN_AO', 'CAI', 'Áo ấm', false, ARRAY['áo ấm','áo khoác']::text[]),
    ('00000000-0000-4000-8000-0000000a1030'::uuid, 'CHAN_MEN', 'TAM', 'Bạt che', true, ARRAY['bạt che','tấm bạt','bạt che mưa']::text[]),
    ('00000000-0000-4000-8000-0000000a1031'::uuid, 'DO_DUNG', 'CAI', 'Đèn pin', true, ARRAY['đèn pin','đèn sạc']::text[]),
    ('00000000-0000-4000-8000-0000000a1032'::uuid, 'DO_DUNG', 'CAI', 'Áo phao', true, ARRAY['áo phao','phao cứu sinh']::text[]),
    ('00000000-0000-4000-8000-0000000a1033'::uuid, 'DO_DUNG', 'CAI', 'Nồi nấu ăn', true, ARRAY['nồi nấu','xoong nồi']::text[]),
    ('00000000-0000-4000-8000-0000000a1034'::uuid, 'DO_DUNG', 'CAI', 'Pin sạc dự phòng', true, ARRAY['sạc dự phòng','pin dự phòng']::text[])
  ) AS fixture(id, item_type_code, unit_code, name, returnable, aliases)
  JOIN item_type t ON t.code = fixture.item_type_code
  JOIN unit u ON u.code = fixture.unit_code
 WHERE NOT EXISTS (SELECT 1 FROM item i WHERE lower(i.name) = lower(fixture.name) AND i.unit_code = fixture.unit_code)
ON CONFLICT DO NOTHING;

-- One norm per new category, outside the default bundle: it applies only when the SOS names one of these goods.
INSERT INTO need_norm (category, item_type_code, quantity_basis, qty_adult, qty_child, qty_elderly,
                       people_per_unit, fixed_quantity, default_item_id, in_default_bundle)
SELECT v.category, v.item_type_code, v.basis, v.adult, v.child, v.elderly, v.per_unit, v.fixed, i.id, false
  FROM (VALUES
    ('INFANT_MILK', 'SUA_TRE_EM', 'BY_GROUP',     0.000, 1.000, 0.000, NULL::int, NULL::numeric, '00000000-0000-4000-8000-0000000a1023'::uuid),
    ('HYGIENE',     'VE_SINH',    'PER_N_PEOPLE', 0.000, 0.000, 0.000, 4,         NULL,          '00000000-0000-4000-8000-0000000a1029'::uuid),
    ('CLOTHING',    'QUAN_AO',    'PER_N_PEOPLE', 0.000, 0.000, 0.000, 1,         NULL,          '00000000-0000-4000-8000-0000000a102c'::uuid),
    ('ESSENTIALS',  'DO_DUNG',    'PER_REQUEST',  0.000, 0.000, 0.000, NULL,      1.000,         '00000000-0000-4000-8000-0000000a1031'::uuid)
  ) AS v(category, item_type_code, basis, adult, child, elderly, per_unit, fixed, item_id)
  JOIN item i ON i.id = v.item_id AND i.item_type_code = v.item_type_code
ON CONFLICT (category) DO NOTHING;

-- Opening stock for the new goods in every active demo warehouse (ids 0000000a2...). Movements, never direct balance writes.
CREATE TEMP TABLE goods_stock (item_id uuid PRIMARY KEY, quantity int) ON COMMIT DROP;
INSERT INTO goods_stock VALUES
  ('00000000-0000-4000-8000-0000000a1020', 120), ('00000000-0000-4000-8000-0000000a1021', 150),
  ('00000000-0000-4000-8000-0000000a1022', 100), ('00000000-0000-4000-8000-0000000a1023', 40),
  ('00000000-0000-4000-8000-0000000a1024', 120), ('00000000-0000-4000-8000-0000000a1025', 60),
  ('00000000-0000-4000-8000-0000000a1026', 80),  ('00000000-0000-4000-8000-0000000a1027', 40),
  ('00000000-0000-4000-8000-0000000a1028', 50),  ('00000000-0000-4000-8000-0000000a1029', 60),
  ('00000000-0000-4000-8000-0000000a102a', 60),  ('00000000-0000-4000-8000-0000000a102b', 50),
  ('00000000-0000-4000-8000-0000000a102c', 80),  ('00000000-0000-4000-8000-0000000a102d', 60),
  ('00000000-0000-4000-8000-0000000a102e', 80),  ('00000000-0000-4000-8000-0000000a102f', 60),
  ('00000000-0000-4000-8000-0000000a1030', 40),  ('00000000-0000-4000-8000-0000000a1031', 30),
  ('00000000-0000-4000-8000-0000000a1032', 30),  ('00000000-0000-4000-8000-0000000a1033', 20),
  ('00000000-0000-4000-8000-0000000a1034', 20);

INSERT INTO stock_balance (warehouse_id, item_id)
SELECT w.id, g.item_id
  FROM warehouse w CROSS JOIN goods_stock g JOIN item i ON i.id = g.item_id
 WHERE w.status = 'ACTIVE' AND w.id::text LIKE '00000000-0000-4000-8000-0000000a2%'
ON CONFLICT (warehouse_id, item_id) DO NOTHING;

INSERT INTO stock_movement (balance_id, movement_type, delta_on_hand, delta_reserved, operation_ref, actor_user_id, reason)
SELECT b.id, 'OPENING', g.quantity, 0, 'OPEN:GOODS:' || right(b.warehouse_id::text, 5) || ':' || right(b.item_id::text, 4),
       '00000000-0000-4000-8000-000000000105', 'Tồn đầu kỳ hàng cứu trợ bổ sung (dữ liệu giả lập)'
  FROM stock_balance b JOIN goods_stock g ON g.item_id = b.item_id
 WHERE b.warehouse_id::text LIKE '00000000-0000-4000-8000-0000000a2%'
   AND NOT EXISTS (SELECT 1 FROM stock_movement m WHERE m.balance_id = b.id);
