import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('both completed workload cases have distinct valid tracking codes', () => {
  const sql = readFileSync(new URL('../../../docs/backend/seed/seed-team-workload-response.sql', import.meta.url), 'utf8');
  const codes = [...sql.matchAll(/\('(?:tired|busy)',\s*'[^']+',\s*'([^']+)'/gu)].map(match => match[1]);
  assert.equal(new Set(codes).size, 2);
  for (const code of codes) assert.match(code, /^[0-9A-HJKMNP-TV-Z]{10,16}$/u);
});
