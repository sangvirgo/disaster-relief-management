import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import pg from 'pg';

const env = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const artifact = new URL('../../../test-artifacts/grouped-goods-failure-2026-12-06.json', import.meta.url);
const state = JSON.parse(readFileSync(artifact));
const save = () => writeFileSync(artifact, JSON.stringify(state, null, 2));
const ports = { identity: 3001, response: 3002, logistics: 3003 };
async function call(service, path, token, body, expected = 200) {
  const response = await fetch(`http://127.0.0.1:${ports[service]}/api/v1/${service}/${path}`, {
    method: body ? 'POST' : 'GET', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const value = await response.json();
  if (response.status !== expected) throw new Error(`${path}: HTTP ${response.status} ${value.code || ''} ${value.message || ''}`);
  return value;
}
const login = async (username) => (await call('identity', 'auth/login', null,
  { username, password: env.SEED_PASSWORD, client_kind: 'NATIVE' })).access_token;
const db = new pg.Client({ host: '127.0.0.1', port: Number(env.POSTGRES_HOST_PORT), user: 'postgres',
  password: env.POSTGRES_PASSWORD, database: 'c48_logistics' });
try {
  const leader = await login('tinhnguyen2');
  const ops = await login('vanhanh1');
  const coord = await login('dieuphoi1');
  const outsider = await login('nguoidan2');
  const missionId = state.mission_id;
  const requestId = state.requests[1].id;
  const supply = (await call('logistics', `supply-requests?mission_id=${missionId}`, leader)).items
    .find((item) => item.id === state.supply_request_id);
  if (!supply || supply.status !== 'HANDED_OVER') throw new Error('Expected handed-over supply request');
  const itemId = '00000000-0000-4000-8000-0000000a1010';
  await db.connect();
  const stock = async () => (await db.query('SELECT on_hand::text FROM stock_balance WHERE warehouse_id=$1 AND item_id=$2',
    [supply.warehouse.id, itemId])).rows[0]?.on_hand;
  const before = await stock();
  const body = { expected_version: supply.version, request_id: requestId,
    reason: 'Đội không giao được hàng tại SOS giả lập và mang lại đúng kho.' };
  const forbidden = state.supply_return_id ? { code: 'FORBIDDEN' } :
    await call('logistics', `supply-requests/${supply.id}/returns`, outsider, body, 403);
  const requested = state.supply_return_id ? { id: state.supply_return_id, status: 'REQUESTED', version: 1 } :
    await call('logistics', `supply-requests/${supply.id}/returns`, leader, body, 201);
  state.supply_return_id = requested.id; save();
  if (requested.status !== 'REQUESTED' || forbidden.code !== 'FORBIDDEN') throw new Error('Return request authorization failed');
  if (await stock() !== before) throw new Error('Return request credited stock before warehouse approval');
  const queue = await call('logistics', 'supply-requests/returns/queue?limit=20', ops);
  const row = queue.items.find((item) => item.id === requested.id);
  if (!row || row.lines.length !== 1 || Number(row.lines[0].quantity) !== 1 || 'request_id' in row || 'mission_id' in row || 'pickup_code' in row)
    throw new Error('Warehouse return queue is incomplete or exposes SOS details');
  const deniedConfirm = await call('logistics', `supply-requests/returns/${requested.id}/confirm`, leader,
    { expected_version: requested.version }, 403);
  if (deniedConfirm.code !== 'FORBIDDEN') throw new Error('Leader confirmed own return');
  const confirmed = await call('logistics', `supply-requests/returns/${requested.id}/confirm`, ops,
    { expected_version: requested.version });
  const after = await stock();
  if (confirmed.status !== 'CONFIRMED' || Number(after) - Number(before) !== 1) throw new Error('Stock was not credited exactly once');
  const movement = await db.query("SELECT delta_on_hand::text FROM stock_movement WHERE supply_return_id=$1 AND movement_type='RETURN'", [requested.id]);
  if (movement.rowCount !== 1 || Number(movement.rows[0].delta_on_hand) !== 1) throw new Error('Missing append-only RETURN movement');
  const fulfillment = await call('logistics', `requests/${requestId}/fulfillment`, coord);
  if (!fulfillment.needs.some((need) => Number(need.issued_unsettled) === 0)) throw new Error('Issued goods remain unsettled after return');
  const sos = await call('response', `requests/${requestId}`, coord);
  if (sos.status !== 'TRIAGED') throw new Error('Failed SOS did not remain open');
  const queueAfter = await call('logistics', 'supply-requests/returns/queue?limit=20', ops);
  if (queueAfter.items.some((item) => item.id === requested.id)) throw new Error('Confirmed return remains in pending queue');
  state.return_check = { status: confirmed.status, stock_before: before, stock_after: after, sos_status: sos.status };
  save();
  console.log(JSON.stringify({ result: 'PASS', return_status: confirmed.status, stock_increment: 1,
    movement_count: movement.rowCount, sos_status: sos.status, outsider_forbidden: true, leader_confirm_forbidden: true }));
} catch (error) {
  state.return_failure = error instanceof Error ? error.message : String(error); save();
  console.error(JSON.stringify({ result: 'FAIL', error: state.return_failure }));
  process.exitCode = 1;
} finally { await db.end().catch(() => undefined); }
