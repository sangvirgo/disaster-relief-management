import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the rejected citizen fixture has both a decision and a reporter timeline event', () => {
  const sql = readFileSync(new URL('../../../docs/backend/seed/seed-citizen1-demo-response.sql', import.meta.url), 'utf8');
  assert.match(sql, /CREATE TEMP TABLE c1_rejection[\s\S]*WHERE s.code = 'STEP000007'[\s\S]*r.status = 'REJECTED'/);
  assert.match(sql, /INSERT INTO verification_decision[\s\S]*'REJECTED', reviewer_id, reason, 'CLEARLY_INVALID'/);
  assert.match(sql, /'REQUEST_REJECTED', 'REPORTER', 'SUBMITTED', 'REJECTED', d.reason/);
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM request_event[\s\S]*e.event_type = 'REQUEST_REJECTED'\)/);
});
