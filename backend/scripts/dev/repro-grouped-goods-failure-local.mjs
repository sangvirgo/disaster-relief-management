import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';

// Persistent synthetic records in the primary local C48 databases. No reset or direct audit-table writes.
const env = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const artifact = new URL('../../../test-artifacts/grouped-goods-failure-2026-12-06.json', import.meta.url);
const state = { label: 'KIỂM THỬ LOCAL SOS GỘP CÓ HÀNG 2026-12-06', at: new Date().toISOString(), requests: [] };
const save = () => writeFileSync(artifact, JSON.stringify(state, null, 2));
const ports = { identity: 3001, response: 3002, logistics: 3003 };
async function call(service, path, token, body, expected = 200, method = body ? 'POST' : 'GET') {
  const result = await fetch(`http://127.0.0.1:${ports[service]}/api/v1/${service}/${path}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const value = result.status === 204 ? {} : await result.json();
  if (result.status !== expected) throw new Error(`${service}/${path}: HTTP ${result.status} ${value.code || ''} ${value.message || ''}`);
  return value;
}
const login = async (name) => (await call('identity', 'auth/login', null,
  { username: name, password: env.SEED_PASSWORD, client_kind: 'NATIVE' })).access_token;
async function routeAction(token, missionId, action, stopId, note) {
  const view = await call('response', `missions/${missionId}/route`, token);
  await call('response', `missions/${missionId}/route-actions`, token, {
    expected_version: view.version, action, ...(stopId ? { stop_id: stopId } : {}), ...(note ? { note } : {}),
  });
  return call('response', `missions/${missionId}/route`, token);
}
async function waitRoute(token, missionId) {
  for (let i = 0; i < 25; i++) {
    const view = await call('response', `missions/${missionId}/route`, token);
    if (view.route_state === 'READY') return view;
    if (view.route_state === 'FAILED') throw new Error(`Mission replan failed: ${view.route_error}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Mission replan did not reach READY');
}
try {
  const admin = await login('admin');
  const coord = await login('dieuphoi1');
  const citizen = await login('nguoidan1');
  const leader = await login('tinhnguyen2');
  const outsider = await login('nguoidan2');
  const operations = await login('vanhanh1');
  const campaigns = await call('response', 'campaigns?status=ACTIVE&limit=100', coord);
  const campaign = campaigns.items.find((item) => /Hồ Chí Minh/u.test(item.name));
  if (!campaign) throw new Error('No active Hồ Chí Minh campaign');
  state.campaign_id = campaign.id;
  const skills = await call('response', 'skills', coord);
  const team = await call('response', 'teams', admin, {
    name: `${state.label} ${Date.now()}`, team_kind: 'VOLUNTEER', reporting_mode: 'APP',
    leader_user_id: '00000000-0000-4000-8000-000000000124', skill_codes: (skills.items || skills).map((item) => item.code),
  }, 201);
  state.team_id = team.id; save();
  await call('response', `teams/${team.id}/position`, leader, {
    location: { type: 'Point', coordinates: [106.698, 10.775], source: 'GPS' }, accuracy_m: 10,
    captured_at: new Date().toISOString(), note: 'Vị trí đội giả lập.',
  }, 204, 'PUT');
  const coordinates = [[106.700, 10.775], [106.704, 10.776]];
  for (const [index, point] of coordinates.entries()) {
    const sos = await call('response', 'requests', citizen, {
      incident_category_code: 'FLOOD', description: `${state.label} · điểm ${index + 1}, dữ liệu giả lập.`,
      // One need per route since 2026-12-15: a group is all rescue or all relief (ROUTE_NEEDS_MIXED otherwise).
      people_affected: 2, needs_rescue: false, needs_relief_supplies: true,
      reporter_declared_danger: false, location: { type: 'Point', coordinates: point, source: 'MANUAL_PIN' },
    }, 201);
    state.requests.push({ id: sos.id }); save();
    let detail = await call('response', `requests/${sos.id}`, coord);
    if (detail.campaign_id !== campaign.id) {
      await call('response', `requests/${sos.id}/attach-campaign`, coord, { expected_version: detail.version, campaign_id: campaign.id });
      detail = await call('response', `requests/${sos.id}`, coord);
    }
    await call('response', `requests/${sos.id}/start-verification`, coord, { expected_version: detail.version });
    detail = await call('response', `requests/${sos.id}`, coord);
    await call('response', `requests/${sos.id}/verify`, coord, { expected_version: detail.version,
      basis: 'EVIDENCE_REVIEWED', reason: 'Đối chiếu dữ liệu giả lập trên local.' });
    detail = await call('response', `requests/${sos.id}`, coord);
    await call('response', `requests/${sos.id}/triage`, coord, { expected_version: detail.version,
      priority: index === 0 ? 'P1' : 'P3', priority_basis: 'COMPLETE', reason: 'Ưu tiên do điều phối viên chọn trong diễn tập.' });
  }
  const itemId = '00000000-0000-4000-8000-0000000a1010';
  const goodsRequestId = state.requests[1].id;
  await call('logistics', 'needs', coord, { request_id: goodsRequestId, work_cycle: 1, item_id: itemId,
    quantity: '1', reason: 'Một túi gạo cho SOS giả lập.' }, 201);
  const draft = await call('response', 'mission-drafts', coord, {
    anchor_request_id: state.requests[0].id, request_ids: state.requests.map((item) => item.id), team_id: team.id,
    override_reason: 'Đội APP giả lập đủ kỹ năng và đã báo vị trí mới.',
  }, 202);
  state.draft_id = draft.id; save();
  let prepared = draft;
  for (let i = 0; i < 45 && ['QUEUED', 'COMPUTING'].includes(prepared.status); i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    prepared = await call('response', `mission-drafts/${draft.id}`, coord);
  }
  if (prepared.status !== 'READY') throw new Error(`Draft ${prepared.status}: ${prepared.error_code}`);
  console.log(JSON.stringify({ step: 'route_ready', stops: prepared.route.stops.map((stop) => stop.kind) }));
  const mission = await call('response', `mission-drafts/${draft.id}/offer`, coord, { expected_version: prepared.version }, 201);
  state.mission_id = mission.id; save();
  let view = await routeAction(leader, mission.id, 'ACCEPT');
  const first = view.stops.find((stop) => stop.kind === 'SOS' && stop.request_id === state.requests[0].id);
  if (view.stops[0]?.id !== first?.id) throw new Error('P1 SOS was not first; cannot test anchor-before-warehouse');
  view = await routeAction(leader, mission.id, 'START', first.id);
  view = await routeAction(leader, mission.id, 'ARRIVE', first.id);
  view = await routeAction(leader, mission.id, 'COMPLETE_STOP', first.id, 'Đã hỗ trợ xong SOS P1 giả lập.');
  view = await waitRoute(leader, mission.id);
  const warehouse = view.stops.find((stop) => stop.kind === 'WAREHOUSE');
  if (!warehouse) throw new Error('No warehouse stop after anchor completion');
  view = await routeAction(leader, mission.id, 'START', warehouse.id);
  view = await routeAction(leader, mission.id, 'ARRIVE', warehouse.id);
  const warehouseId = view.route.supply_plan.warehouse.id;
  const body = { mission_id: mission.id, warehouse_id: warehouseId,
    lines: [{ request_id: goodsRequestId, item_id: itemId, quantity: '1' }] };
  const denied = await call('logistics', 'supply-requests', outsider, body, 403);
  const supply = await call('logistics', 'supply-requests', leader, body, 201);
  state.supply_request_id = supply.id; save();
  console.log(JSON.stringify({ step: 'F2', outsider_code: denied.code, leader_status: supply.status }));
  await call('logistics', `supply-requests/${supply.id}/hand-over`, operations,
    { expected_version: supply.version, pickup_code: supply.pickup_code });
  view = await routeAction(leader, mission.id, 'COMPLETE_STOP', warehouse.id, 'Đã nhận hàng tại kho giả lập.');
  view = await waitRoute(leader, mission.id);
  const target = view.stops.find((stop) => stop.kind === 'SOS' && stop.request_id === goodsRequestId);
  view = await routeAction(leader, mission.id, 'START', target.id);
  view = await routeAction(leader, mission.id, 'ARRIVE', target.id);
  view = await routeAction(leader, mission.id, 'FAIL_STOP', target.id, 'Không tiếp cận được SOS giả lập; hàng còn trên đội.');
  const request = await call('response', `requests/${goodsRequestId}`, coord);
  await call('response', `missions/${mission.id}/review-failure`, coord, {
    expected_version: request.version, request_id: goodsRequestId, disposition: 'NO_FURTHER_ACTION',
    reason: 'Đã rà soát báo cáo thất bại trên dữ liệu giả lập; chưa có cách quyết toán hàng.',
  });
  view = await call('response', `missions/${mission.id}/route`, coord);
  const closeout = await call('response', `missions/${mission.id}/closeout`, coord, { expected_version: view.version });
  state.closeout = { closed: closeout.closed, blocked: closeout.blocked, items: closeout.items.map((item) => ({ request_id: item.request_id, status: item.status, code: item.code })) };
  save();
  console.log(JSON.stringify({ step: 'N5', mission_status: view.status, failure_closeout_ready: view.stops.find((stop) => stop.id === target.id)?.failure_closeout_ready,
    closed: closeout.closed, blocked: closeout.blocked, blocked_codes: closeout.items.filter((item) => item.status === 'BLOCKED').map((item) => item.code) }));
} catch (error) {
  state.failure = error instanceof Error ? error.message : String(error); save();
  console.error(JSON.stringify({ step: 'failed', error: state.failure }));
  process.exitCode = 1;
}
