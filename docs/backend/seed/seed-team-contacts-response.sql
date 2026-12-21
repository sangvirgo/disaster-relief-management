-- Demo only: fake contact phones for seeded rescue teams (APP and COORDINATOR) so the citizen tracker can show
-- a team line. Numbers use the 09000xxxxx range (not real subscribers), are derived from the team id, and only fill
-- teams that have no phone yet, so the file is additive and idempotent. Runs after all other team seeds.
UPDATE rescue_team
   SET contact_phone = '09000' || lpad(((hashtext(id::text) & 2147483647) % 100000)::text, 5, '0')
 WHERE contact_phone IS NULL;

-- Complete the previous single-plate demo only when its synthetic plate still matches.
-- Never replace an existing extra list or a manually chosen primary plate.
WITH numbered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS seq FROM rescue_team
)
UPDATE rescue_team t
   SET vehicle_plate = '43A-' || to_char(n.seq / 100.0, 'FM000.00'),
       extra_plates = ARRAY['43B-' || to_char(n.seq / 100.0, 'FM000.00')]
  FROM numbered n
 WHERE t.id = n.id AND cardinality(t.extra_plates) = 0
   AND (t.vehicle_plate IS NULL OR t.vehicle_plate = '43A-' || to_char(n.seq / 100.0, 'FM000.00'));
