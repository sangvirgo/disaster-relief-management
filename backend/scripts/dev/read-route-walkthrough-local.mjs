import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';

// Read-only verification of business records created through the local Web UI. No setup or cleanup writes.
const config = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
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



const missionId='d12df61e-0cc4-436c-9cc5-dadf1a92f862';
const token=await login('dieuphoi1');
const d=await call('response','mission-drafts/21992679-02f8-40a5-a43b-4ba8b672b7ab',undefined,token);
const v=await call('response',`missions/${missionId}/route`,undefined,token);
assert.equal(d.status,'OFFERED');
assert.equal(v.status,'PARTIALLY_COMPLETED');
const stops=v.stops.filter(s=>s.kind==='SOS');
assert.equal(stops.filter(s=>s.status==='COMPLETED' && s.request_status==='CLOSED').length,3);
assert.equal(stops.filter(s=>s.status==='FAILED' && s.request_status==='TRIAGED').length,1);
assert.equal(v.route_revision,2);
assert.equal(v.route.stops.length,1);
assert(d.route.geometry.coordinates.length>10);
assert.equal(d.route.stops[0].priority,'P1');
const leader=await login('doitruong3');
const receipts=await call('logistics',`supply-requests?mission_id=${missionId}`,undefined,leader);
assert.equal(receipts.items.length,2);
assert(receipts.items.every(s=>s.status==='HANDED_OVER' && s.delivered_at && s.has_shortfall));
const rice=receipts.items.flatMap(s=>s.lines).filter(l=>l.item_id==='00000000-0000-4000-8000-0000000a1001');
assert.equal(rice.reduce((n,l)=>n+Number(l.shortfall_quantity),0),122);
const ops=await login('vanhanh1');
const stock=await call('logistics','stock?warehouse_id=00000000-0000-4000-8000-0000000a2010&limit=20',undefined,ops);
const riceStock=stock.items.find(s=>s.item_id==='00000000-0000-4000-8000-0000000a1001');
const waterStock=stock.items.find(s=>s.item_id==='00000000-0000-4000-8000-0000000a1003');
assert.equal(Number(riceStock.on_hand),0);assert.equal(Number(waterStock.on_hand),470);
const drive=await call('logistics','public/donation-drives/15d56438-b488-47e7-a500-ccc0990f86ca',undefined,ops);
assert.equal(drive.status,'OPEN');
await call('logistics','supply-gaps/refresh',{},undefined,401);
await call('logistics','supply-gaps/refresh',{},token,403);
const result={mission_id:missionId,status:v.status,route_revision:v.route_revision,
 original_route:{distance_m:d.route.distance_m,duration_s:d.route.duration_s,geometry_points:d.route.geometry.coordinates.length,kinds:d.route.stops.map(s=>s.kind)},
 remaining_route:{distance_m:v.route.distance_m,stops:v.route.stops.length},
 stops:stops.map(s=>({request_id:s.request_id,status:s.status,request_status:s.request_status,priority:s.priority})),
 receipts:receipts.items.map(s=>({id:s.id,request_id:s.request_id,status:s.status,delivered:!!s.delivered_at,lines:s.lines})),
 stock:{rice_on_hand:riceStock.on_hand,water_on_hand:waterStock.on_hand},drive:{id:drive.id,status:drive.status},refresh_guards:{anonymous:401,coordinator:403},checks:'passed'};
writeFileSync(new URL('../../../test-artifacts/route-role-walkthrough.json',import.meta.url),JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
