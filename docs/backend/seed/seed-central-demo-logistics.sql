-- Dispatch demo for c48_logistics: one stocked warehouse near each central SOS cluster and in each hazard-prone area
-- (hazard-areas.ts) that had none within about 70 km, then non-overlapping service circles for all seeded warehouses. Additive and idempotent; runs after the base and expansion seeds.

CREATE TEMP TABLE central_warehouse (no int, id uuid, name text, lon float8, lat float8) ON COMMIT DROP;
INSERT INTO central_warehouse
SELECT no, ('00000000-0000-4000-8000-0000000a2e' || lpad(no::text, 2, '0'))::uuid, name, lon, lat FROM (VALUES
  (1, 'Kho demo Đà Nẵng',    108.1720, 16.0420),
  (2, 'Kho demo Quảng Bình', 106.5680, 17.4680),
  (3, 'Kho demo Hà Tĩnh',    105.8600, 18.3430),
  (4, 'Kho demo Quảng Ngãi', 108.7580, 15.1210),
  (5, 'Kho demo Quy Nhơn',   109.1720, 13.7790),
  (6, 'Kho demo Huế',        107.5500, 16.4640),
  (7,  'Kho demo Hà Giang',   104.9800, 22.8200),
  (8,  'Kho demo Điện Biên',  103.0170, 21.3900),
  (9,  'Kho demo Quảng Ninh', 107.0800, 20.9600),
  (10, 'Kho demo Hải Phòng',  106.6800, 20.8500),
  (11, 'Kho demo Thanh Hóa',  105.7700, 19.8000),
  (12, 'Kho demo Phú Yên',    109.3000, 13.0950),
  (13, 'Kho demo Khánh Hòa',  109.1800, 12.2450),
  (14, 'Kho demo Gia Lai',    108.0000, 13.9800),
  (15, 'Kho demo Lâm Đồng',   108.4500, 11.9400),
  (16, 'Kho demo An Giang',   105.4350, 10.3800)
) AS w(no, name, lon, lat);

INSERT INTO warehouse (id, name, address_note, location, location_public, service_radius_m)
SELECT id, name, 'Địa điểm giả lập phục vụ trình diễn điều phối', ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, true, 6000
  FROM central_warehouse ON CONFLICT (id) DO NOTHING;

INSERT INTO stock_balance (warehouse_id, item_id)
SELECT w.id, i.id FROM central_warehouse w JOIN item i ON i.id IN (
  '00000000-0000-4000-8000-0000000a1001', '00000000-0000-4000-8000-0000000a1002',
  '00000000-0000-4000-8000-0000000a1003', '00000000-0000-4000-8000-0000000a1007')
ON CONFLICT (warehouse_id, item_id) DO NOTHING;

INSERT INTO stock_movement (balance_id, movement_type, delta_on_hand, delta_reserved, operation_ref, actor_user_id, reason)
-- Council demo: stock is deliberately tight so shortages show. Da Nang (many SOS) is lowest, the other central warehouses are
-- moderate, the hazard-area warehouses hold more. Rice / noodles / bottled water / blankets.
SELECT b.id, 'OPENING',
       CASE WHEN w.no = 1 THEN CASE right(b.item_id::text, 4) WHEN '1001' THEN 30 WHEN '1002' THEN 40 WHEN '1003' THEN 24 ELSE 10 END
            WHEN w.no <= 6 THEN CASE right(b.item_id::text, 4) WHEN '1001' THEN 120 WHEN '1002' THEN 100 WHEN '1003' THEN 80 ELSE 40 END
            ELSE CASE right(b.item_id::text, 4) WHEN '1001' THEN 200 WHEN '1002' THEN 200 WHEN '1003' THEN 150 ELSE 80 END END,
       0, 'OPEN:CENTRAL:' || w.no || ':' || right(b.item_id::text, 4),
       '00000000-0000-4000-8000-000000000105', 'Tồn đầu kỳ kho demo miền Trung (dữ liệu giả lập)'
  FROM central_warehouse w JOIN stock_balance b ON b.warehouse_id = w.id
 WHERE NOT EXISTS (SELECT 1 FROM stock_movement m WHERE m.balance_id = b.id);

-- A radius of less than half the distance to the nearest other warehouse guarantees that no two circles overlap.
UPDATE warehouse w SET service_radius_m = greatest(1, least(w.service_radius_m, floor(nearest.distance_m / 2)::int - 50))
  FROM (
    SELECT a.id, min(ST_Distance(a.location, b.location)) AS distance_m
      FROM warehouse a JOIN warehouse b ON b.id <> a.id AND b.location IS NOT NULL AND b.status = 'ACTIVE'
     WHERE a.location IS NOT NULL AND a.status = 'ACTIVE'
     GROUP BY a.id
  ) AS nearest
 WHERE w.id = nearest.id AND w.id::text LIKE '00000000-0000-4000-8000-0000000a2%' AND w.service_radius_m IS NOT NULL;

-- The other four items (can water, first-aid kit, bandages, mosquito net), so medical and water SOS also find stock in every demo
-- warehouse. Quantities differ per item; the Da Nang first-aid kits are deliberately low to show the "low stock" warning.
INSERT INTO stock_balance (warehouse_id, item_id)
SELECT w.id, i.id FROM central_warehouse w JOIN item i ON i.id IN (
  '00000000-0000-4000-8000-0000000a1004', '00000000-0000-4000-8000-0000000a1005',
  '00000000-0000-4000-8000-0000000a1006', '00000000-0000-4000-8000-0000000a1008')
-- Category gaps for the demo: Hue holds no first-aid kits or bandages, Quang Binh holds no canned water or mosquito nets.
WHERE NOT ((w.no = 6 AND right(i.id::text, 4) IN ('1005', '1006')) OR (w.no = 2 AND right(i.id::text, 4) IN ('1004', '1008')))
ON CONFLICT (warehouse_id, item_id) DO NOTHING;

INSERT INTO stock_movement (balance_id, movement_type, delta_on_hand, delta_reserved, operation_ref, actor_user_id, reason)
SELECT b.id, 'OPENING',
       CASE right(b.item_id::text, 4)
         WHEN '1004' THEN CASE WHEN w.no = 1 THEN 30 ELSE 100 END WHEN '1005' THEN CASE WHEN w.no = 1 THEN 12 ELSE 40 END
         WHEN '1006' THEN CASE WHEN w.no = 1 THEN 8 ELSE 20 END ELSE CASE WHEN w.no = 1 THEN 10 ELSE 30 END END,
       0, 'OPEN:CENTRAL:' || w.no || ':' || right(b.item_id::text, 4),
       '00000000-0000-4000-8000-000000000105', 'Tồn đầu kỳ kho demo, bổ sung vật phẩm (dữ liệu giả lập)'
  FROM central_warehouse w JOIN stock_balance b ON b.warehouse_id = w.id
 WHERE NOT EXISTS (SELECT 1 FROM stock_movement m WHERE m.balance_id = b.id);
