-- Demo only: every seeded team holds every skill (boat, first aid, climbing, truck driver, radio), so no team is hidden
-- from dispatch for any incident category. Additive and idempotent; runs last, after all other team seeds.
INSERT INTO team_skill (team_id, skill_code)
SELECT t.id, s.code FROM rescue_team t CROSS JOIN skill s
ON CONFLICT DO NOTHING;
