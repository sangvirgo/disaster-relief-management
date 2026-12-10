-- Demo only: fake contact phones for seeded rescue teams (APP and COORDINATOR) so the citizen tracker can show
-- a team line. Numbers use the 09000xxxxx range (not real subscribers), are derived from the team id, and only fill
-- teams that have no phone yet, so the file is additive and idempotent. Runs after all other team seeds.
UPDATE rescue_team
   SET contact_phone = '09000' || lpad(((hashtext(id::text) & 2147483647) % 100000)::text, 5, '0')
 WHERE contact_phone IS NULL;
