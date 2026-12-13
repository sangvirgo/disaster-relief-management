-- The matching TRIAGED shelter SOS and its admission are seeded in Response first.
-- Both items exceed the eligible demo warehouses' stock and have no seeded incoming pledges.
INSERT INTO fulfillment_cycle (request_id, work_cycle, campaign_id)
VALUES ('00000000-0000-4000-8000-00000000f022', 1, '00000000-0000-4000-8000-0000000000c4')
ON CONFLICT (request_id, work_cycle) DO NOTHING;

INSERT INTO relief_need (id, cycle_id, item_id, original_quantity, requested_quantity, source)
SELECT fixture.id, cycle.id, fixture.item_id, fixture.quantity, fixture.quantity, 'CONFIRMED'
  FROM fulfillment_cycle cycle CROSS JOIN (VALUES
    ('00000000-0000-4000-8000-0000000b1041'::uuid, '00000000-0000-4000-8000-0000000a1004'::uuid, 240),
    ('00000000-0000-4000-8000-0000000b1042'::uuid, '00000000-0000-4000-8000-0000000a1002'::uuid, 160)
  ) AS fixture(id, item_id, quantity)
 WHERE cycle.request_id = '00000000-0000-4000-8000-00000000f022' AND cycle.work_cycle = 1
   AND cycle.campaign_id = '00000000-0000-4000-8000-0000000000c4' AND cycle.state = 'OPEN'
ON CONFLICT DO NOTHING;
