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


const coord=await login('dieuphoi1');
const mission='f203f79b-100b-4680-892b-2cf260754a29';
const root=JSON.parse(readFileSync(new URL('../../../test-artifacts/route-recovery-ui.json',import.meta.url))).requests[0].id;
const request=await call('response','requests/'+root,undefined,coord);
assert.equal(request.status,'TRIAGED');assert.equal(request.priority,'P1');
const supplies=await call('logistics','supply-requests?mission_id='+mission,undefined,coord);

const receipt=supplies.items.find(s=>s.routed_delivery);assert(receipt);
if(process.argv.includes('--hand-over') && receipt.status==='READY'){
 await call('logistics','supply-requests/'+receipt.id+'/hand-over',{expected_version:receipt.version,pickup_code:receipt.pickup_code},await login('vanhanh1'));
 console.log('PASS: failed SOS back in TRIAGED with P1; warehouse handover completed through local API.');
}else{
 const view=await call('response','missions/'+mission+'/route',undefined,coord);
 assert.equal(view.status,'PARTIALLY_COMPLETED');
 assert.equal(view.stops.filter(s=>s.kind==='SOS' && s.status==='COMPLETED').length,3);
 assert.equal(view.stops.filter(s=>s.kind==='SOS' && s.status==='FAILED').length,1);
 assert(receipt.delivered_at,'Goods delivery must be explicitly recorded');
 console.log('PASS: 3 completed / 1 failed, partial mission, failed P1 returned to queue and goods delivered at its SOS.');
}
