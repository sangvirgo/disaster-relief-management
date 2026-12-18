import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { create } from 'zustand';
import { markerColor, markerLabels, missionMap, pendingStop, roadCoordinates } from '../src/features/volunteer/utils/missionMap.ts';

const plan = coordinates => ({ geometry: { type: 'LineString', coordinates }, duration_s: 360, distance_m: 2100 });
const position = { latitude: 10, longitude: 106, captured_at: new Date().toISOString() };
const view = {
  route_state: 'READY',
  initial_route: plan([[106, 10], [106.1, 10.1], [106.2, 10.2]]),
  route: plan([[106.1, 10.1], [106.18, 10.15], [106.2, 10.2]]),
  team_position: position,
  stops: ['COMPLETED', 'FAILED', 'CANCELLED', 'EN_ROUTE', 'PENDING'].map((status, i) => ({ id: String(i + 1), status, sequence: i + 1 })),
};

test('live route keeps all original pins but uses only the revised road', () => {
  const live = missionMap(view, false);
  assert.deepEqual(live.stops.map(s => s.sequence), [1, 2, 3, 4, 5]);
  assert.equal(live.stops.find(pendingStop).id, '4');
  assert.deepEqual(roadCoordinates(live.route), [[10.1, 106.1], [10.15, 106.18], [10.2, 106.2]]);
  assert.equal(live.team_position, position);
  const updated = missionMap({ ...view, team_position: { ...position, latitude: 11 } }, false);
  assert.equal(updated.team_position.latitude, 11);
});

test('UC-03 completion advances the target without hiding the confirmed team position or stop', () => {
  const stops = view.stops.map(s => s.id === '4' ? { ...s, status: 'COMPLETED', location: position } : s);
  const live = missionMap({ ...view, stops, route_state: 'COMPUTING' }, false);
  const current = live.stops.find(pendingStop);
  assert.equal(current.id, '5');
  assert.equal(live.route, null);
  assert.equal(live.team_position, live.stops[3].location);
  assert.deepEqual(live.stops.map(s => markerLabels[markerColor(s, current.id)]),
    ['Đã hoàn thành', 'Không hoàn thành', 'Đã hủy', 'Đã hoàn thành', 'Điểm hiện tại của tuyến']);
  assert.equal(markerLabels[markerColor(current, '4')], 'Điểm chờ đến');
  assert.equal(markerLabels[markerColor({ ...current, kind: 'WAREHOUSE' }, '4')], 'Kho chờ lấy hàng');
  assert.equal(markerLabels[markerColor(current, undefined, 'COMPLETED')], 'Đã hoàn thành');
  assert.equal(markerLabels[markerColor(current, undefined, 'DECLINED')], 'Đã từ chối');
});

test('pending or failed recalculation never displays the old road or estimates', () => {
  for (const route_state of ['QUEUED', 'COMPUTING', 'FAILED']) {
    assert.equal(missionMap({ ...view, route_state }, false).route, null);
  }
  assert.equal(missionMap({ ...view, route: null }, false).route, null);
  for (const route of [null, plan([]), plan([[106, 10]]), plan([[106, 10], [0, NaN]])]) {
    assert.deepEqual(roadCoordinates(route), []);
  }
});

test('terminal overview shows all stops and original route without a live team marker', () => {
  const result = missionMap(view, true);
  assert.equal(result.route, view.initial_route);
  assert.equal(result.stops.length, 5);
  assert.equal(result.team_position, null);
});

test('no inferred original plan, team position or reroute from a GPS change', () => {
  assert.equal(missionMap({ ...view, initial_route: null }, true).route, null);
  assert.equal(missionMap({ ...view, team_position: null }, false).team_position, null);
  assert.equal(missionMap({ ...view, team_position: { ...position, latitude: 11 } }, false).route, view.route);
});

test('GPS is opt-in, foreground-only, session-scoped and discards an in-flight fix after stop', async () => {
  const source = readFileSync(new URL('../src/store/teamGps.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const app = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
  const auth = { user: { id: 'leader' } };
  const sent = [];
  let tick, cleanup, resolveFix, expire;
  const location = {
    Accuracy: { High: 1 },
    requestForegroundPermissionsAsync: async () => ({ granted: true }),
    getForegroundPermissionsAsync: async () => ({ granted: true }),
    getCurrentPositionAsync: async () => ({ coords: { longitude: 106, latitude: 10 }, timestamp: Date.now() }),
  };
  const modules = {
    react: { useEffect: effect => { cleanup = effect(); } },
    'react-native': { AppState: app }, 'expo-location': location, zustand: { create },
    './authStore': { useAuthStore: Object.assign(selector => selector(auth), { getState: () => auth }) },
    '../api/responseApi': { ResponseApi: { updateTeamPosition: async (...args) => sent.push(args) } },
    '../api/client': {},
  };
  const gps = {};
  runInNewContext(outputText, { exports: gps, require: id => modules[id],
    setTimeout(fn, ms) { assert.equal(ms, 15000); expire = fn; }, clearTimeout() {},
    setInterval(fn, ms) { assert.equal(ms, 20000); tick = fn; }, clearInterval() {} });
  const state = gps.useTeamGps;
  gps.useTeamGps = Object.assign(selector => selector(state.getState()), state);
  gps.useTeamGpsPublisher();
  assert.equal(tick, undefined);
  await gps.startTeamGps('team');
  gps.useTeamGpsPublisher();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent[0][0], 'team');
  assert.deepEqual([...sent[0][1].coordinates], [106, 10]);
  app.currentState = 'background';
  await tick();
  app.currentState = 'active';
  auth.user.id = 'other';
  await tick();
  assert.equal(sent.length, 1);
  auth.user.id = 'leader';
  location.getCurrentPositionAsync = () => new Promise(resolve => { resolveFix = resolve; });
  const stalled = tick();
  await new Promise(resolve => setImmediate(resolve));
  expire();
  await stalled;
  assert.match(state.getState().error, /tín hiệu GPS/);
  const pending = tick();
  await new Promise(resolve => setImmediate(resolve));
  gps.stopTeamGps();
  resolveFix({ timestamp: Date.now(), coords: { longitude: 107, latitude: 11 } });
  await pending;
  assert.equal(sent.length, 1);
  cleanup();
});
