import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';

// Persistent, explicitly labelled demo records in the primary local stack. No reset or cleanup SQL.
const config = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const artifact = new URL('../../../test-artifacts/mission-routing-' + (process.argv.includes('--supplies') ? 'supplies' : 'local') + '.json', import.meta.url);
const ports = { identity:3001, response:3002, logistics:3003 };
async function call(service, path, body, token, expected = 200, key = randomUUID(), method) {
  const response = await fetch(`http://127.0.0.1:${ports[service]}/api/v1/${service}/${path}`, { method: method || (body ? 'POST' : 'GET'), headers: {
    ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': key } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = response.status === 204 ? {} : await response.json();
  if (response.status !== expected) throw new Error(`${path}: ${response.status} ${value.code || 'UNKNOWN'} ${value.message || ''}`);
  return value;
}
const login = async username => (await call('identity','auth/login',{ username,password:config.SEED_PASSWORD,client_kind:'NATIVE' })).access_token;



const coord=await login('dieuphoi1');const id='f203f79b-100b-4680-892b-2cf260754a29';
const view=await call('response','missions/'+id+'/route',undefined,coord);
const done=view.stops.filter(s=>s.kind==='SOS'&&s.status==='COMPLETED');assert.equal(done.length,3);assert(done.every(s=>s.request_status==='CLOSED'));
const failed=view.stops.find(s=>s.kind==='SOS'&&s.status==='FAILED');assert.equal(failed.request_status,'TRIAGED');assert.equal(failed.priority,'P1');
const key=randomUUID();const result=await call('response','missions/'+id+'/closeout',{expected_version:view.version},coord,200,key);assert.equal(result.closed,3);
assert.deepEqual(await call('response','missions/'+id+'/closeout',{expected_version:view.version},coord,200,key),result);
await call('response','missions/'+id+'/closeout',{expected_version:view.version-1},coord,409);
await call('response','missions/'+id+'/closeout',{expected_version:view.version},undefined,401);
await call('response','missions/'+id+'/closeout',{expected_version:view.version},await login('nguoidan2'),403);
console.log('PASS: three CLOSED / failed P1 TRIAGED; safe replay; stale/anonymous/citizen rejected.');
