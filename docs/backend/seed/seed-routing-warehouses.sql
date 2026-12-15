-- Opt-in local routing fixtures. Never replenish stock when replayed.
BEGIN;
WITH sites(id,name,lon,lat) AS (VALUES
  ('00000000-0000-4000-8000-0000000b9101'::uuid,'Kho tiếp tế Hàng Bạc',105.851,21.033),
  ('00000000-0000-4000-8000-0000000b9102'::uuid,'Kho tiếp tế Trần Hưng Đạo',105.855,21.020),
  ('00000000-0000-4000-8000-0000000b9103'::uuid,'Kho tiếp tế Cầu Giấy',105.798,21.036),
  ('00000000-0000-4000-8000-0000000b9104'::uuid,'Kho tiếp tế Trâu Quỳ',105.937,21.006))
INSERT INTO warehouse(id,name,address_note,location,location_public,service_radius_m)
SELECT id,name,'Hà Nội',ST_SetSRID(ST_MakePoint(lon,lat),4326)::geography,true,500
FROM sites ON CONFLICT (id) DO NOTHING;

WITH stock(id,qty) AS (VALUES
  ('00000000-0000-4000-8000-0000000b9101'::uuid,5),
  ('00000000-0000-4000-8000-0000000b9102'::uuid,1),
  ('00000000-0000-4000-8000-0000000b9103'::uuid,80),
  ('00000000-0000-4000-8000-0000000b9104'::uuid,1)),
added AS (
  INSERT INTO stock_balance(warehouse_id,item_id)
  SELECT id,'00000000-0000-4000-8000-0000000a1003' FROM stock
  ON CONFLICT (warehouse_id,item_id) DO NOTHING RETURNING id,warehouse_id)
INSERT INTO stock_movement(balance_id,movement_type,delta_on_hand,delta_reserved,operation_ref,actor_user_id,reason)
SELECT a.id,'OPENING',s.qty,0,'OPEN:HANOI:'||s.id,'00000000-0000-4000-8000-000000000105','Nhập nước uống đầu kỳ'
FROM added a JOIN stock s ON s.id=a.warehouse_id;
COMMIT;
