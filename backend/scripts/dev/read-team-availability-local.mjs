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



for(const user of ['vol_leader3','vol_leader4','vol_leader_seed']) {const token=await login(user);const teams=await call('response','teams?limit=10',undefined,token);console.log(user,JSON.stringify(teams));}
