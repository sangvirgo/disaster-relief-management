import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';

// Run against the primary local stack only. Never print credentials or response bodies.
const env = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const base = 'http://127.0.0.1:8080';
const sessions = new Map();
const results = [];
async function login(user) {
  if (sessions.has(user)) return sessions.get(user);
  const r = await fetch(base + '/api/v1/identity/auth/login', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: user, password: process.env.C48_TEST_PASSWORD || env.SEED_PASSWORD, client_kind: 'NATIVE' }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`Login ${user}: ${r.status} ${j.code}`);
  sessions.set(user, j.access_token); return j.access_token;
}
async function api(user, service, path, body, method = body ? 'POST' : 'GET') {
  const r = await fetch(`${base}/api/v1/${service}/${path}`, { method,
    headers: { ...(user ? { authorization: `Bearer ${await login(user)}` } : {}),
      ...(body ? { 'content-type': 'application/json', 'idempotency-key': randomUUID() } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({})); return { status: r.status, body: j };
}
function record(id, result, expected) {
  const item = { id, status: result.status, code: result.body.code, expected, pass: result.status === expected };
  results.push(item); console.log(JSON.stringify(item));
}
const requests = await api('dieuphoi1', 'response', 'requests?limit=1');
if (!requests.body.items?.[0]) throw new Error('A visible local SOS is required');
record('G34', await api('dieuphoi1', 'response', `requests/${requests.body.items[0].id}/evidence`), 200);
record('G41', await api('vanhanh1', 'logistics', 'items', { name: '[QA-EVENING] invalid unit ' + randomUUID(),
  unit_code: 'XXX', item_type_code: 'FOOD' }), 400);
writeFileSync(new URL('../../../test-artifacts/evening-local-probes.json', import.meta.url), JSON.stringify(results, null, 2));
