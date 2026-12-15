import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';

const env = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const ports = { identity: 3001, response: 3002, logistics: 3003 };
async function call(service, path, token, body, expected = 200, method) {
  const reply = await fetch(`http://127.0.0.1:${ports[service]}/api/v1/${service}/${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}),
      ...(service === 'response' && path === 'requests' && !token ? { 'X-Tracking-Secret': randomBytes(32).toString('base64url') } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const value = await reply.json();
  if (reply.status !== expected) throw new Error(`${path}: ${reply.status} ${value.code ?? ''} ${value.message ?? ''}`);
  return value;
}
const login = async username => (await call('identity', 'auth/login', null,
  { username, password: env.SEED_PASSWORD, client_kind: 'NATIVE' })).access_token;
const coord = await login('dieuphoi1');
const leader = await login('doitruong4');
const operations = await login('vanhanh1');
const campaignId = '00000000-0000-4000-8000-0000000000c3';
const teamId = '00000000-0000-4000-8000-0000000000aa';
const partial = process.argv.includes('--partial');
const itemId = partial ? '00000000-0000-4000-8000-0000000a1003' : '00000000-0000-4000-8000-0000000a1001';
const team = await call('response', `teams/${teamId}`, leader);
if (!team.skill_codes?.includes('BOAT')) await call('response', `teams/${teamId}`, leader,
  { expected_version: team.version, skill_codes: [...new Set([...(team.skill_codes ?? []), 'BOAT'])] }, 200, 'PATCH');
const situations = partial ? [
  { coordinates: [106.700, 10.775], description: 'Mười hai người đang trú ở nhà văn hóa, đường trước cổng còn ngập. Cần đội hỗ trợ di chuyển và mang thêm nước uống.', phone: '0908123421', needsGoods: true },
  { coordinates: [106.702, 10.776], description: 'Mấy hộ trong hẻm bị cô lập vì đoạn cuối hẻm ngập sâu, nước uống sắp hết.', phone: '0908123422', needsGoods: true },
  { coordinates: [106.704, 10.777], description: 'Điểm trú ở cuối đường có khoảng mười hai người, nước uống còn ít. Nhờ đội ghé hỗ trợ và mang nước đóng chai.', phone: '0908123423', needsGoods: true },
] : [
  { coordinates: [106.700, 10.775], description: 'Nước ngập gần cửa nhà, hai người đang đợi ở tầng trệt. Nhờ đội đưa ra đường lớn, cần thêm gạo.', phone: '0908123411', needsGoods: true },
  { coordinates: [106.702, 10.776], description: 'Hẻm còn ngập, cả nhà đã an toàn trên gác nhưng hết gạo.', phone: '0908123412', needsGoods: true },
  { coordinates: [106.704, 10.777], description: 'Hai người ở nhà phía sau chưa ra được. Lối vào ngập tới đầu gối, cần ít gạo mang theo.', phone: '0908123413', needsGoods: true },
];
const reuse = process.argv.find(argument => argument.startsWith('--reuse='))?.slice('--reuse='.length);
const requests = reuse ? reuse.split(',').map(id => ({ id })) : [];
if (!reuse) for (const [index, situation] of situations.entries()) {
  const sos = await call('response', 'requests', null, {
    incident_category_code: 'FLOOD', description: situation.description, people_affected: partial ? 12 : 2,
    // One need per route since 2026-12-15: a group is all rescue or all relief (ROUTE_NEEDS_MIXED otherwise).
    needs_rescue: !situation.needsGoods, needs_relief_supplies: situation.needsGoods,
    ...(situation.needsGoods ? { relief_items_text: partial ? 'Nước đóng chai' : 'Gạo' } : {}),
    reporter_name: ['Nguyễn Văn Hòa', 'Trần Thị Mai', 'Lê Quốc An'][index],
    reporter_contact_phone: situation.phone, reporter_declared_danger: false,
    location: { type: 'Point', coordinates: situation.coordinates, source: 'MANUAL_PIN' },
  }, 201);
  let detail = await call('response', `requests/${sos.id}`, coord);
  if (detail.campaign_id !== campaignId) {
    await call('response', `requests/${sos.id}/attach-campaign`, coord,
      { expected_version: detail.version, campaign_id: campaignId });
    detail = await call('response', `requests/${sos.id}`, coord);
  }
  await call('response', `requests/${sos.id}/start-verification`, coord, { expected_version: detail.version });
  detail = await call('response', `requests/${sos.id}`, coord);
  await call('response', `requests/${sos.id}/verify`, coord,
    { expected_version: detail.version, basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu thông tin vị trí và tình trạng người báo cung cấp.' });
  detail = await call('response', `requests/${sos.id}`, coord);
  await call('response', `requests/${sos.id}/triage`, coord,
    { expected_version: detail.version, priority: index === 1 ? 'P1' : 'P3', priority_basis: 'COMPLETE', reason: 'Điều phối viên đánh giá tình trạng và khả năng tiếp cận.' });
  if (situation.needsGoods) await call('logistics', 'needs', coord,
    { request_id: sos.id, work_cycle: 1, item_id: itemId, quantity: partial ? '80' : '8',
      reason: partial ? 'Điểm trú cần nước uống cho người đang chờ hỗ trợ.' : 'Gia đình cần thêm gạo trong thời gian chờ hỗ trợ.' }, 201);
  requests.push(sos);
}
const existingMissionId = process.argv.find(argument => argument.startsWith('--mission='))?.slice('--mission='.length);
let mission = { id: existingMissionId };
if (!existingMissionId) {
  const draft = await call('response', 'mission-drafts', coord,
    { anchor_request_id: requests[0].id, request_ids: requests.map(request => request.id), team_id: teamId,
      override_reason: 'Đội ở gần và có thể đi một tuyến qua các điểm này.' }, 202);
  let planned = draft;
  for (let attempt = 0; attempt < 30 && ['QUEUED', 'COMPUTING'].includes(planned.status); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    planned = await call('response', `mission-drafts/${draft.id}`, coord);
  }
  assert.equal(planned.status, 'READY', planned.error_code ?? 'Chưa tính được tuyến');
  assert.equal(planned.route.supply_plan.targets.length, 2);
  mission = await call('response', `mission-drafts/${draft.id}/offer`, coord,
    { expected_version: planned.version }, 201);
}
let view = await call('response', `missions/${mission.id}/route`, leader);
async function action(name, stop) {
  await call('response', `missions/${mission.id}/route-actions`, leader,
    { action: name, expected_version: view.version, ...(stop ? { stop_id: stop.id } : {}),
      note: 'Đội đã báo lại tình hình tại điểm.' });
  view = await call('response', `missions/${mission.id}/route`, leader);
}
if (view.status === 'OFFERED') await action('ACCEPT');
for (const stop of view.stops.filter(item => !['COMPLETED','FAILED','CANCELLED'].includes(item.status))) {
  if (stop.status === 'PENDING') await action('START', stop);
  if (stop.status !== 'ON_SCENE') await action('ARRIVE', stop);
  if (stop.kind === 'WAREHOUSE') {
    const lines = view.route.supply_plan.targets.flatMap(target => target.lines.map(line => ({ ...line, request_id: target.request_id })));
    if (partial) {
      const blanketId = '00000000-0000-4000-8000-0000000a1013';
      for (const target of view.route.supply_plan.targets) lines.push({ request_id: target.request_id, item_id: blanketId, quantity: '25' });
    }
    const existing = await call('logistics', `supply-requests?mission_id=${mission.id}`, leader);
    for (const open of existing.items.filter(item => item.status === 'READY')) await call('logistics', `supply-requests/${open.id}/cancel`, leader,
      { expected_version: open.version, reason: 'Điều chỉnh số lượng sau khi nắm rõ nhu cầu tại điểm trú.' });
    const receipt = await call('logistics', 'supply-requests', leader,
      { mission_id: mission.id, warehouse_id: view.route.supply_plan.warehouse.id, lines }, 201);
    const queue = await call('logistics', `supply-requests?mission_id=${mission.id}`, leader);
    assert.equal(queue.items.filter(item => item.status === 'READY').length, 1);
    assert.equal(new Set(receipt.lines.map(line => line.request_id)).size, 2);
    if (partial) assert(receipt.lines.some(line => Number(line.shortfall_quantity) > 0), 'Kho phải thiếu ít nhất một phần hàng');
    await call('logistics', `supply-requests/${receipt.id}/hand-over`, operations,
      { expected_version: receipt.version, pickup_code: receipt.pickup_code });
  }
  if (view.route.supply_plan.targets.some(target => target.request_id === stop.request_id)) {
    const current = await call('logistics', `supply-requests?mission_id=${mission.id}`, leader);
    const receipt = current.items.find(item => item.status === 'HANDED_OVER');
    assert(receipt);
    await call('logistics', `supply-requests/${receipt.id}/deliver`, leader,
      { expected_version: receipt.version,
        request_id: stop.request_id, reason: 'Đã giao phần hàng mang theo cho gia đình.' });
  }
  await action('COMPLETE_STOP', stop);
}
assert.equal(view.status, 'COMPLETED');
if (partial) {
  const refresh = await call('logistics', 'supply-gaps/refresh', operations, undefined, 200, 'POST');
  const receipts = await call('logistics', `supply-requests?mission_id=${mission.id}`, leader);
  const receipt = receipts.items.find(item => item.status === 'HANDED_OVER');
  assert(receipt.lines.some(line => Number(line.shortfall_quantity) > 0));
  const gaps = await call('logistics', 'supply-gaps?status=OPEN&limit=100', operations);
  const proposed = gaps.items.find(gap => gap.item_id === '00000000-0000-4000-8000-0000000a1013' && gap.severity === 'RED' && gap.campaign_ids.includes(campaignId) && gap.draft);
  assert(proposed,
    `Thiếu hàng phải còn trong đề xuất của quản lý vận hành; refresh=${JSON.stringify(refresh)}`);
  if (process.argv.includes('--accept')) await call('logistics', `supply-gaps/${proposed.id}/accept`, operations,
    { expected_version: proposed.version });
}
console.log(JSON.stringify({ mission_id: mission.id, sos: requests.map(request => request.id),
  supply_request_count: 1, target_count: 2, status: view.status, partial }));
