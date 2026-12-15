import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';

// Creates labelled synthetic records only in the main local C48 stack. No reset or cleanup SQL.
const env = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const withRelief = process.argv.includes('--relief-last');
const artifact = new URL(`../../../test-artifacts/grouped-route-repro-2026-12-06${withRelief ? '-relief' : ''}.json`, import.meta.url);
const state = { label: 'KIỂM THỬ LOCAL GOM SOS 2026-12-06', created_at: new Date().toISOString(), requests: [] };
function save() { writeFileSync(artifact, JSON.stringify(state, null, 2)); }
async function api(service, path, token, body, expected = 200, method = body ? 'POST' : 'GET') {
  const response = await fetch(`http://127.0.0.1:${service === 'identity' ? 3001 : 3002}/api/v1/${service}/${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = response.status === 204 ? {} : await response.json();
  if (response.status !== expected) throw new Error(`${service}/${path}: HTTP ${response.status} ${data.code || ''} ${data.message || ''}`);
  return data;
}
async function login(username) {
  const result = await api('identity', 'auth/login', null, { username, password: env.SEED_PASSWORD, client_kind: 'NATIVE' });
  return result.access_token;
}

try {
  const coord = await login('dieuphoi1');
  const citizen = await login('nguoidan1');
  const campaigns = await api('response', 'campaigns?status=ACTIVE&limit=100', coord);
  const campaign = campaigns.items.find((item) => /Hồ Chí Minh/u.test(item.name));
  if (!campaign) throw new Error('No active Hồ Chí Minh campaign in local seed');
  state.campaign_id = campaign.id;
  const skills = await api('response', 'skills', coord);
  const team = await api('response', 'teams', coord, {
    name: `${state.label} ${Date.now()}`,
    team_kind: 'VOLUNTEER', reporting_mode: 'COORDINATOR',
    external_contact_note: 'Đội giả lập để kiểm tra tính tuyến trên máy local.',
    skill_codes: (skills.items || skills).map((item) => item.code),
  }, 201);
  state.team_id = team.id;
  save();
  await api('response', `teams/${team.id}/position`, coord, {
    location: { type: 'Point', coordinates: [106.698, 10.775], source: 'COORDINATOR_REPORTED' },
    captured_at: new Date().toISOString(), note: 'Vị trí đội giả lập trong vùng SOS.',
  }, 204, 'PUT');
  console.log(JSON.stringify({ step: 'team_position', team_id: team.id, result: 'ok' }));
  for (const [index, coordinates] of [[106.7000, 10.7750], [106.7040, 10.7760], [106.7080, 10.7780]].entries()) {
    const sos = await api('response', 'requests', citizen, {
      incident_category_code: 'FLOOD',
      description: `${state.label} · SOS ${index + 1}, cần đội hỗ trợ di chuyển đến nơi an toàn. Đây là dữ liệu giả lập.`,
      // One need per route since 2026-12-15: a group is all rescue or all relief (ROUTE_NEEDS_MIXED otherwise).
      people_affected: 2, needs_rescue: !withRelief, needs_relief_supplies: withRelief,
      reporter_declared_danger: false, location: { type: 'Point', coordinates, source: 'MANUAL_PIN' },
    }, 201);
    state.requests.push({ id: sos.id }); save();
    let detail = await api('response', `requests/${sos.id}`, coord);
    if (detail.campaign_id !== campaign.id) {
      await api('response', `requests/${sos.id}/attach-campaign`, coord, { expected_version: detail.version, campaign_id: campaign.id });
      detail = await api('response', `requests/${sos.id}`, coord);
    }
    await api('response', `requests/${sos.id}/start-verification`, coord, { expected_version: detail.version });
    detail = await api('response', `requests/${sos.id}`, coord);
    await api('response', `requests/${sos.id}/verify`, coord, { expected_version: detail.version, basis: 'EVIDENCE_REVIEWED', reason: 'Đối chiếu dữ liệu giả lập để kiểm tra tuyến local.' });
    detail = await api('response', `requests/${sos.id}`, coord);
    await api('response', `requests/${sos.id}/triage`, coord, { expected_version: detail.version, priority: index === 1 ? 'P1' : 'P3', priority_basis: 'COMPLETE', reason: 'Điều phối viên chọn ưu tiên cho dữ liệu giả lập.' });
    console.log(JSON.stringify({ step: 'sos_ready', index: index + 1, request_id: sos.id }));
  }
  const anchor = state.requests[0].id;
  const nearby = await api('response', `requests/${anchor}/nearby-suggestions?limit=20`, coord);
  console.log(JSON.stringify({ step: 'nearby', new_matches: state.requests.slice(1).filter((item) => nearby.items.some((row) => row.id === item.id)).length }));
  const draft = await api('response', 'mission-drafts', coord, {
    anchor_request_id: anchor, request_ids: state.requests.map((item) => item.id), team_id: team.id,
    override_reason: 'Đội giả lập đã báo vị trí mới trong vùng SOS để kiểm tra tuyến.',
  }, 202);
  state.draft_id = draft.id; save();
  console.log(JSON.stringify({ step: 'draft_created', draft_id: draft.id, status: draft.status }));
  let current = draft;
  for (let attempt = 0; attempt < 45 && ['QUEUED', 'COMPUTING'].includes(current.status); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    current = await api('response', `mission-drafts/${draft.id}`, coord);
    if (attempt === 0 || current.status !== draft.status || attempt % 5 === 4)
      console.log(JSON.stringify({ step: 'draft_poll', attempt: attempt + 1, status: current.status, error_code: current.error_code || null }));
  }
  state.draft_status = current.status; state.error_code = current.error_code || null; save();
  if (current.status !== 'READY') throw new Error(`Route did not become READY: ${current.status} ${current.error_code || ''}`);
  console.log(JSON.stringify({ step: 'route_ready', stop_count: current.route?.stops?.length, distance_m: current.route?.distance_m, provider: current.route?.provider }));
  const mission = await api('response', `mission-drafts/${draft.id}/offer`, coord, { expected_version: current.version }, 201);
  state.mission_id = mission.id; save();
  const view = await api('response', `missions/${mission.id}/route`, coord);
  console.log(JSON.stringify({ step: 'offered', mission_id: mission.id, mission_status: view.status, route_state: view.route_state, stops: view.stops.length }));
} catch (error) {
  state.failure = error instanceof Error ? error.message : String(error); save();
  console.error(JSON.stringify({ step: 'failed', error: state.failure }));
  process.exitCode = 1;
}
