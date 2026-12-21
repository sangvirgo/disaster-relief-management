// mission_event is append-only. Shift the offer and all its events together at read time.
// The seed offers five minutes before acceptance and completes thirty minutes before now.
export const demoWorkloadOffset = () => process.env.C48_DEMO_KEEP_TEAM_POSITIONS === 'on'
  ? `CASE m.id
       WHEN '8849093f-6771-45d5-8f6d-e9cc07ed823f' THEN q.query_time - m.created_at - interval '1025 minutes'
       WHEN 'e60a9bd0-4cad-47d8-8310-824e6f05cb39' THEN q.query_time - m.created_at - interval '275 minutes'
       ELSE interval '0' END`
  : "interval '0'";
