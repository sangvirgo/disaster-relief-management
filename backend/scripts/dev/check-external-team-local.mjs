import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';

// Host-only acceptance probe against the main local APIs; retains synthetic history.
const config = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const ingress = 'http://127.0.0.1:8080/api/v1';
async function call(service, path, token, method = 'GET', body, expected = 200, commandKey = randomUUID()) {
  const result = await fetch(`${ingress}/${service}/${path}`, { method, headers: {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...(method !== 'GET' ? { 'Idempotency-Key': commandKey } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = result.status === 204 ? null : await result.json();
  assert.equal(result.status, expected, `${method} ${path}: ${result.status} ${value?.code ?? ''} ${value?.message ?? ''}`);
  if (expected >= 400) assert.match(value.message, /[à-ỹđ]/iu, 'human-readable error must be Vietnamese');
  return value;
}
async function login(username) {
  return (await call('identity', 'auth/login', null, 'POST', { username, password: config.SEED_PASSWORD, client_kind: 'NATIVE' })).access_token;
}
const coord = await login('dieuphoi1');
const sub = await login('dieuphoiphu1');
const citizen = await login('nguoidan1');
const uiRequest = process.argv.find(arg => arg.startsWith('--ui-request='))?.split('=')[1];
const uiTeam = process.argv.find(arg => arg.startsWith('--ui-team='))?.split('=')[1];
if (uiRequest && uiTeam) {
  const current = await call('response', `requests/${uiRequest}`, coord);
  const offered = await call('response', `requests/${uiRequest}/missions`, coord, 'POST', { expected_version: current.version, team_id: uiTeam, override_reason: 'Nhiệm vụ giả lập để kiểm tra giao diện ghi thay đội' }, 201);
  await call('response', `requests/${uiRequest}/release`, coord, 'POST', {});
  console.log(JSON.stringify({ result: 'UI_READY', request_id: uiRequest, mission_id: offered.id }));
  process.exit(0);
}
const create = { name: `KIỂM THỬ đội ngoài hệ thống ${Date.now()}`, team_kind: 'GOVERNMENT', reporting_mode: 'COORDINATOR', external_contact_note: 'Liên hệ giả lập qua bộ đàm', skill_codes: [] };
await call('response', 'teams', null, 'POST', create, 401);
await call('response', 'teams', sub, 'POST', create, 403);
await call('response', 'teams', coord, 'POST', { ...create, reporting_mode: 'APP' }, 403);
await call('response', 'teams', coord, 'POST', { ...create, external_contact_note: ' ' }, 400);
const createKey = randomUUID();
let team = await call('response', 'teams', coord, 'POST', create, 201, createKey);
assert.equal((await call('response', 'teams', coord, 'POST', create, 201, createKey)).id, team.id);
const appTeams = await call('response', 'teams?reporting_mode=APP&limit=1', coord);
if (appTeams.items.length) await call('response', `teams/${appTeams.items[0].id}`, coord, 'PATCH', { expected_version: appTeams.items[0].version, name: 'Không được sửa' }, 403);
await call('response', `teams/${team.id}/members`, coord, 'POST', { user_id: '00000000-0000-4000-8000-00000000010e' }, 403);
team = await call('response', `teams/${team.id}`, coord, 'PATCH', { expected_version: team.version, name: `${create.name} đã cập nhật`, external_contact_note: 'Đầu mối giả lập đã cập nhật' });
await call('response', `teams/${team.id}`, coord, 'PATCH', { expected_version: team.version - 1, name: 'Phiên bản cũ' }, 409);
const position = coordinates => ({ location: { type: 'Point', coordinates, source: 'COORDINATOR_REPORTED' }, captured_at: new Date().toISOString(), note: 'Nguồn tin kiểm thử bộ đàm' });
await call('response', `teams/${team.id}/position`, coord, 'PUT', position([105.84, 21.03]), 204);
await call('response', `teams/${team.id}/position`, coord, 'PUT', position([105.84001, 21.03001]), 204);
assert.deepEqual((await call('response', `teams/${team.id}`, coord)).position.location.coordinates, [105.84001, 21.03001]);
team = await call('response', `teams/${team.id}`, coord, 'PATCH', { expected_version: team.version, status: 'INACTIVE' });
assert.equal(team.status, 'INACTIVE');
team = await call('response', `teams/${team.id}`, coord, 'PATCH', { expected_version: team.version, status: 'ACTIVE' });

const campaigns = await call('response', 'campaigns?limit=10', coord);
const campaign = campaigns.items.find(row => row.status === 'ACTIVE');
assert.ok(campaign, 'requires an existing ACTIVE demo campaign');
await call('response', `campaigns/${campaign.id}/engage`, sub, 'POST', {}, 201);
const sos = await call('response', 'requests', citizen, 'POST', {
  incident_category_code: 'OTHER', description: 'KIỂM THỬ GIẢ LẬP đội cơ quan chức năng hỗ trợ một người tại điểm tập kết, không có nguy hiểm tức thời.',
  reporter_declared_danger: false, needs_rescue: true, needs_relief_supplies: false, people_affected: 1,
  location: { type: 'Point', coordinates: [105.84, 21.03], source: 'MANUAL_PIN' },
}, 201);
const detail = () => call('response', `requests/${sos.id}`, coord);
let request = await detail();
await call('response', `requests/${sos.id}/attach-campaign`, coord, 'POST', { expected_version: request.version, campaign_id: campaign.id });
request = await detail();
await call('response', `requests/${sos.id}/start-verification`, coord, 'POST', { expected_version: request.version });
await call('response', `requests/${sos.id}/contact-attempts`, coord, 'POST', { contact_target: 'REPORTER', outcome: 'REACHED', note: 'Liên lạc giả lập trong kiểm thử local' }, 201);
request = await detail();
await call('response', `requests/${sos.id}/verify`, coord, 'POST', { expected_version: request.version, basis: 'CONTACT_CONFIRMED', reason: 'Đã đối chiếu thông tin giả lập' });
request = await detail();
await call('response', `requests/${sos.id}/triage`, coord, 'POST', { expected_version: request.version, priority: 'P3', priority_basis: 'COMPLETE', reason: 'Quyết định kiểm thử của điều phối viên' });
request = await detail();
const mission = await call('response', `requests/${sos.id}/missions`, coord, 'POST', { expected_version: request.version, team_id: team.id, override_reason: 'Chọn đội giả lập cho kiểm thử' }, 201);
await call('response', `teams/${team.id}`, sub, 'GET', undefined, 403);
let scoped = await call('response', `missions/${mission.id}`, sub);
assert.equal(scoped.can_record_on_behalf, true);
assert.equal(scoped.team.reporting_mode, 'COORDINATOR');
assert.equal(scoped.team.external_contact_note, 'Đầu mối giả lập đã cập nhật');
await call('response', `teams/${team.id}`, coord, 'PATCH', { expected_version: team.version, status: 'INACTIVE' }, 409);
await call('response', `missions/${mission.id}/record-on-behalf`, sub, 'POST', { expected_version: scoped.version, to: 'COMPLETED', recorded_basis: 'RADIO', reported_by: 'Đầu mối giả lập', reason: 'Kiểm thử không nhảy bước', occurred_at: new Date().toISOString(), result: { outcome_note: 'Không được nhảy bước' } }, 409);
for (const to of ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'COMPLETED']) {
  await call('response', `missions/${mission.id}/record-on-behalf`, sub, 'POST', {
    expected_version: scoped.version, to, recorded_basis: 'RADIO', reported_by: 'Đầu mối giả lập', reason: 'Đội báo tiến độ giả lập', occurred_at: new Date().toISOString(),
    ...(to === 'COMPLETED' ? { result: { outcome_note: 'Đã đưa người giả lập đến điểm an toàn' } } : {}),
  });
  scoped = await call('response', `missions/${mission.id}`, sub);
  assert.equal(scoped.status, to);
}
assert.equal(scoped.timeline.items.filter(row => row.recorded_on_behalf).length, 4);
assert.equal((await detail()).status, 'TRIAGED', 'mission completion does not auto-resolve SOS');
console.log(JSON.stringify({ result: 'PASS', team_id: team.id, request_id: sos.id, mission_id: mission.id, checks: 'auth, Vietnamese validation/conflict, external-only permissions, replay, version, explicit position, archive/restore, busy guard, sub-coordinator scoped detail and four transitions, audit timeline; synthetic records retained' }));
