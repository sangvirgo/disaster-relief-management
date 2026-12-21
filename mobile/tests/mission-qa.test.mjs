import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { missionSupplyBlock } from '../src/features/volunteer/utils/supplySettlement.ts';
import { rescueArrival } from '../src/features/volunteer/utils/rescueArrival.ts';
import { missionSituation } from '../src/features/volunteer/utils/missionSituation.ts';
import { parseVehiclePlates, vehiclePlateError } from '../src/utils/formValidation.ts';

test('team vehicles use the same normalized uniqueness and capacity as the API', () => {
  assert.deepEqual(parseVehiclePlates(' 43a-12, 43B-34\n43c-56'), ['43A-12', '43B-34', '43C-56']);
  assert.match(vehiclePlateError('43a-12.34, 43A 1234'), /trùng/);
  const plates = Array.from({ length: 50 }, (_, i) => 'AB' + i).join(', ');
  assert.equal(vehiclePlateError(plates), undefined);
  assert.match(vehiclePlateError(plates + ', AB50'), /50/);
});

test('approved reports replace stale values while dispatch retains the assigned point', () => {
  const mission = {
    description: 'Đang chờ', declared_danger: true, people_affected: 4,
    location: { coordinates: [108, 16] },
  };
  assert.deepEqual(missionSituation(mission), {
    description: 'Đang chờ', people: 4, danger: true, locationChanged: false,
  });
  const current = {
    changed_since_assignment: true, declared_danger: false, people_affected: null,
    description: null, location: { coordinates: [108, 16] },
  };
  mission.current_situation = current;
  assert.deepEqual(missionSituation(mission), {
    description: null, people: null, danger: false, locationChanged: false,
  });
  current.location.coordinates[1] = 16.01;
  assert.equal(missionSituation(mission).locationChanged, true);
  assert.deepEqual(mission.location.coordinates, [108, 16]);
  current.location = null;
  assert.equal(missionSituation(mission).locationChanged, false);
});

test('team plates allow clearing, apply DTO normalization and enforce the 20-character limit', () => {
  for (const value of ['', '  ', ' 43a-123.45 ', 'AB 12', '1'.repeat(20)]) {
    assert.equal(vehiclePlateError(value), undefined);
  }
  for (const value of ['A', '1', 'ABC', '-12', '12.', '43/12', '1'.repeat(21)]) {
    assert.match(vehiclePlateError(value), /Biển số/);
  }
});
import { routeStopTask, stopCompletionTitle } from '../src/features/volunteer/utils/routeStopTask.ts';

test('rescue route forecasts stay relative until acceptance and ignore completed and legacy stops', () => {
  const start = Date.parse('2026-12-20T03:00:00Z');
  const stop = { request_id: 'sos', kind: 'SOS', status: 'PENDING' };
  const point = { id: 'sos', arrival_ms: start + 11 * 60000, rescue_window: { due_ms: start + 8 * 60000 } };
  const plan = { calculated_at: new Date(start).toISOString(), stops: [point] };
  assert.match(rescueArrival(plan, stop, 'OFFERED').estimate, /11 phút/);
  assert.equal(rescueArrival(plan, stop, 'OFFERED').deadline, null);
  assert.equal(rescueArrival(plan, stop, 'ACCEPTED').late, 3);
  assert.equal(rescueArrival(plan, { ...stop, status: 'COMPLETED' }, 'ACCEPTED'), null);
  assert.equal(rescueArrival({ stops: [{ ...point, rescue_window: null }] }, stop, 'ACCEPTED'), null);
});

test('relief stops remain deliveries without a warehouse plan', () => {
  const stop = { kind: 'SOS', needs_rescue: false, delivery_only: false };
  assert.equal(routeStopTask(stop, false), 'Giao hàng');
  assert.equal(routeStopTask(stop, true), 'Giao hàng');
  assert.equal(stopCompletionTitle(stop), 'Hoàn thành giao hàng');
  assert.equal(stopCompletionTitle({ ...stop, delivery_only: true }), 'Hoàn thành giao bổ sung');
  assert.equal(routeStopTask({ ...stop, needs_rescue: true }, false), 'Cứu người');
  assert.equal(routeStopTask({ ...stop, kind: 'WAREHOUSE' }, true), 'Lấy hàng');
});

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('routed stops distinguish rescue-first work, partial delivery and follow-up in the same cycle', () => {
  const stop = { kind: 'SOS', deferred_supply: true, work_cycle: 2, request_work_cycle: 2 };
  assert.equal(routeStopTask({ ...stop, status: 'PENDING' }, false), 'Cứu người trước · giao hàng sau');
  assert.equal(routeStopTask({ ...stop, status: 'COMPLETED' }, false), 'Đã cứu hộ · Chờ giao bổ sung');
  assert.equal(routeStopTask({
    ...stop, status: 'COMPLETED', delivery_only: true, followup_status: 'ON_SCENE',
  }, true), 'Đã giao một phần · Đang giao bổ sung');
  assert.equal(routeStopTask({
    ...stop, status: 'COMPLETED', followup_status: 'COMPLETED', supply_pending: false,
  }, false), 'Đã cứu hộ · Đã giao bổ sung');
  assert.equal(routeStopTask({
    ...stop, status: 'COMPLETED', request_work_cycle: 3, followup_status: 'COMPLETED', supply_pending: false,
  }, false), 'Đã cứu hộ · Chu kỳ trước');
  assert.equal(routeStopTask({ kind: 'SOS', delivery_only: true, status: 'PENDING' }, true), 'Giao hàng bổ sung');
});

test('completion continues after optional evidence fails and warns about the unsent file', () => {
  const screen = source('../src/features/volunteer/screens/MissionDetailScreen.tsx');
  const completion = screen.slice(screen.indexOf('const handleCompleteSubmit'), screen.indexOf('const completeSubmitDisabled'));
  assert.match(completion, /catch \(uploadError\)[\s\S]*?uploadWarning = .*Tệp minh chứng chưa được gửi/);
  assert.match(completion, /if \(!isNetworkAvailable\) \{\s*uploadWarning = 'Tệp minh chứng chưa được gửi vì thiết bị đang ngoại tuyến.'/);
  assert.doesNotMatch(completion.slice(completion.indexOf('catch (uploadError)'), completion.indexOf('const result = await submitMissionProgress')), /\breturn\b/);
  assert.match(completion, /Đã ghi nhận kết quả hoàn thành nhiệm vụ\.\$\{uploadWarning/);
});

test('mobile mission polling and actor probes check membership without probing the mission endpoint', () => {
  const missions = source('../src/features/volunteer/screens/MissionListScreen.tsx');
  assert.match(missions, /setInterval\([\s\S]*?getMyTeams\(userId, 1\)[\s\S]*?if \(!items.length\)[\s\S]*?return;[\s\S]*?getMyMissions/);
  const api = source('../src/api/responseApi.ts');
  assert.match(api, /getMyTeams\(userId: string[\s\S]*?member_user_id: userId/);
  for (const path of [
    '../src/components/common/AppBottomNav.tsx',
    '../src/features/auth/screens/LoginScreen.tsx',
    '../src/features/citizen/screens/EmergencyHomeScreen.tsx',
  ]) assert.doesNotMatch(source(path), /getMyMissions\(/);
});

test('completion waits for pickup or final settlement of issued goods', () => {
  const issued = {
    status: 'HANDED_OVER', routed_delivery: true, request_id: 'sos',
    delivered_at: null, lines: [{ reserved_quantity: '1.50' }],
  };
  assert.equal(missionSupplyBlock([{ status: 'READY' }, issued]), 'PICKUP');
  assert.equal(missionSupplyBlock([issued]), 'SETTLEMENT');
  assert.equal(missionSupplyBlock([{ ...issued, returns: [{ request_id: 'sos', status: 'REQUESTED' }] }]), 'SETTLEMENT');
  assert.equal(missionSupplyBlock([{ ...issued, returns: [{ request_id: 'sos', status: 'CONFIRMED' }] }]), null);
  assert.equal(missionSupplyBlock([{ ...issued, delivered_at: '2026-12-13T05:00:00Z' }]), null);
  assert.equal(missionSupplyBlock([{ ...issued, routed_delivery: false }]), null);
  assert.equal(missionSupplyBlock([{ ...issued, lines: [{ reserved_quantity: '0' }] }]), null);
});

test('a replacement leader can save a progress command while the old leader keeps their legacy draft', async () => {
  const { outputText } = ts.transpileModule(source('../src/utils/secureStore.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const key = source('../src/utils/secureStore.ts').match(/PENDING_MISSION_TRANSITION: '([^']+)'/)[1];
  const stored = new Map();
  const module = { exports: {} };
  runInNewContext(outputText, {
    exports: module.exports,
    require: (name) => ({
      'expo-secure-store': {
        getItemAsync: async (id) => stored.get(id) ?? null,
        setItemAsync: async (id, value) => stored.set(id, value),
        deleteItemAsync: async (id) => stored.delete(id),
      },
      'expo-crypto': { randomUUID: () => 'new-key' },
      'react-native': { Platform: { OS: 'android' } },
    })[name],
  });
  const { StorageService } = module.exports;
  const oldDraft = { missionId: 'mission', actorUserId: 'old-leader', expectedVersion: 3, toStatus: 'ON_SCENE', idempotencyKey: 'old-key' };
  stored.set(`${key}_mission`, JSON.stringify(oldDraft));
  assert.equal(await StorageService.getPendingMissionTransition('mission', 'new-leader'), null);
  const newDraft = await StorageService.getOrCreatePendingMissionTransition({
    missionId: 'mission', actorUserId: 'new-leader', expectedVersion: 4, toStatus: 'COMPLETED', outcomeNote: 'Đã hỗ trợ.',
  });
  assert.equal(newDraft.idempotencyKey, 'new-key');
  assert.equal((await StorageService.getPendingMissionTransition('mission', 'old-leader')).idempotencyKey, 'old-key');
  await StorageService.clearPendingMissionTransition('mission', 'new-leader');
  assert.equal(await StorageService.getPendingMissionTransition('mission', 'new-leader'), null);
  assert.equal((await StorageService.getPendingMissionTransition('mission', 'old-leader')).idempotencyKey, 'old-key');
});
