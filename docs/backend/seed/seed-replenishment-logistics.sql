-- Replenishment walkthrough fixtures. All stock changes go through the ledger. The request IDs for
-- historical fulfilled needs are synthetic Logistics references and are never used for dispatch.
DO $$
DECLARE
  dn uuid := '00000000-0000-4000-8000-0000000a2e01';
  regional uuid := '00000000-0000-4000-8000-0000000a2c05';
  hue uuid := '00000000-0000-4000-8000-0000000a2e06';
  campaign uuid := '00000000-0000-4000-8000-0000000000c4';
  manager_id uuid := '00000000-0000-4000-8000-000000000105';
  water uuid := '00000000-0000-4000-8000-0000000a1004';
  fixture record;
  balance uuid;
  current_available numeric;
  opening numeric;
  history_time timestamptz := now() - interval '10 days';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM relief_need WHERE id='00000000-0000-4000-8000-0000000b1041' AND status='OPEN') THEN
    RETURN;
  END IF;

  -- Keep an existing operational assignment when this seed is rerun.
  INSERT INTO campaign_warehouse (campaign_id,warehouse_id,role,source,distance_m)
  SELECT campaign,dn,'PRIMARY','MANUAL',round(ST_Distance(w.location,s.center))
    FROM warehouse w JOIN campaign_area_snapshot s ON s.campaign_id=campaign
   WHERE w.id=dn AND s.status='ACTIVE'
  ON CONFLICT DO NOTHING;

  -- Existing regional warehouse, about 60 km from the destination, outside all seeded active areas.
  IF EXISTS (SELECT 1 FROM warehouse w WHERE w.id=regional AND w.status='ACTIVE' AND w.location IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM campaign_area_snapshot s WHERE s.status='ACTIVE'
      AND ST_DWithin(s.center,w.location,s.radius_m))) THEN
    INSERT INTO stock_balance (warehouse_id,item_id) VALUES (regional,water) ON CONFLICT DO NOTHING;
    SELECT id,on_hand-reserved INTO STRICT balance,current_available FROM stock_balance WHERE warehouse_id=regional AND item_id=water;
    IF current_available<120 AND NOT EXISTS (SELECT 1 FROM stock_movement WHERE operation_ref='DEMO:REPLENISH:SOURCE:OPEN') THEN
      INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,operation_ref,actor_user_id,reason)
      VALUES (balance,'OPENING',120-current_available,0,'DEMO:REPLENISH:SOURCE:OPEN',manager_id,'Tồn đầu kỳ cho minh họa bổ sung liên kho');
    END IF;
  END IF;

  FOR fixture IN SELECT * FROM (VALUES
    (dn,water,600,150,'DANANG',
      '00000000-0000-4000-8000-0000000bf101'::uuid,'00000000-0000-4000-8000-0000000bf201'::uuid,
      '00000000-0000-4000-8000-0000000bf301'::uuid,'00000000-0000-4000-8000-0000000bf401'::uuid),
    (hue,water,400,80,'HUE',
      '00000000-0000-4000-8000-0000000bf102'::uuid,'00000000-0000-4000-8000-0000000bf202'::uuid,
      '00000000-0000-4000-8000-0000000bf302'::uuid,'00000000-0000-4000-8000-0000000bf402'::uuid)
  ) AS f(warehouse_id,item_id,consumed,available,tag,request_id,cycle_id,need_id,commitment_id)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM stock_movement WHERE operation_ref='DEMO:REPLENISH:'||fixture.tag||':ISSUE');
    SELECT id,on_hand-reserved INTO STRICT balance,current_available
      FROM stock_balance WHERE warehouse_id=fixture.warehouse_id AND item_id=fixture.item_id;
    opening := fixture.consumed + fixture.available - current_available;
    IF opening>0 THEN
      INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,operation_ref,actor_user_id,created_at,reason)
      VALUES (balance,'OPENING',opening,0,'DEMO:REPLENISH:'||fixture.tag||':OPEN',manager_id,
              history_time-interval '1 hour','Tồn đầu kỳ cho minh họa lịch sử tiêu thụ');
    END IF;

    INSERT INTO fulfillment_cycle (id,request_id,work_cycle,created_at)
    VALUES (fixture.cycle_id,fixture.request_id,1,history_time);
    INSERT INTO relief_need (id,cycle_id,item_id,original_quantity,requested_quantity,source,status,created_at)
    VALUES (fixture.need_id,fixture.cycle_id,fixture.item_id,fixture.consumed,fixture.consumed,'CONFIRMED','FULFILLED',history_time);
    INSERT INTO commitment (id,relief_need_id,item_id,warehouse_id,quantity,created_by_user_id,created_at)
    VALUES (fixture.commitment_id,fixture.need_id,fixture.item_id,fixture.warehouse_id,fixture.consumed,manager_id,history_time);
    INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,commitment_id,operation_ref,actor_user_id,created_at)
    VALUES (balance,'RESERVE',0,fixture.consumed,fixture.commitment_id,'DEMO:REPLENISH:'||fixture.tag||':RESERVE',
            manager_id,history_time+interval '1 minute');
    UPDATE commitment SET issued_quantity=fixture.consumed,delivered_quantity=fixture.consumed WHERE id=fixture.commitment_id;
    INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,commitment_id,operation_ref,actor_user_id,created_at)
    VALUES (balance,'ISSUE',-fixture.consumed,-fixture.consumed,fixture.commitment_id,'DEMO:REPLENISH:'||fixture.tag||':ISSUE',
            manager_id,history_time+interval '2 minutes');
  END LOOP;
END $$;
