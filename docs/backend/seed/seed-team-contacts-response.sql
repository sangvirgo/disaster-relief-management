-- Demo only: fake contact phones for seeded rescue teams (APP and COORDINATOR) so the citizen tracker can show
-- a team line. Numbers use the 09000xxxxx range (not real subscribers), are derived from the team id, and only fill
-- teams that have no phone yet, so the file is additive and idempotent. Runs after all other team seeds.
UPDATE rescue_team
   SET contact_phone = '09000' || lpad(((hashtext(id::text) & 2147483647) % 100000)::text, 5, '0')
 WHERE contact_phone IS NULL;

-- Synthetic primary plates for both reporting modes. Preserve manual entries on reruns.
WITH numbered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS seq FROM rescue_team
)
UPDATE rescue_team t
   SET vehicle_plate = '43A-' || to_char(n.seq / 100.0, 'FM000.00')
  FROM numbered n
 WHERE t.id = n.id AND t.vehicle_plate IS NULL;
