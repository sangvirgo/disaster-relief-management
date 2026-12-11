import assert from 'node:assert/strict';
import test from 'node:test';
import { blockedBySecondP1, hasCompletedMissionInCycle, tooFarToGroup, usesRoute } from '../src/features/coordinator/dispatchRules.ts';

const delivery = { campaign_id: 'c', needs_rescue: false, needs_relief_supplies: true };
const rescue = { campaign_id: 'c', needs_rescue: true, needs_relief_supplies: false };
const combined = { campaign_id: 'c', needs_rescue: true, needs_relief_supplies: true };

test('routes every SOS in a campaign unless a single one is offered directly', () => {
  for (const sos of [delivery, rescue, combined]) {
    assert.equal(usesRoute(sos, 1, false), true);
    assert.equal(usesRoute(sos, 1, true), false);
    assert.equal(usesRoute(sos, 2, true), true);
    assert.equal(usesRoute({ ...sos, campaign_id: null }, 1, false), false);
  }
});

test('allows one P1 per mission', () => {
  assert.equal(blockedBySecondP1([{ priority: 'P1' }], { priority: 'P1' }), true);
  assert.equal(blockedBySecondP1([{ priority: 'P1' }], { priority: 'P2' }), false);
  assert.equal(blockedBySecondP1([{ priority: 'P3' }], { priority: 'P1' }), false);
});

test('detects completed missions in the current cycle so a failed earlier mission cannot recommend another team', () => {
  const history = [
    { status: 'FAILED', work_cycle: 4 },
    { status: 'COMPLETED', work_cycle: 4 },
    { status: 'COMPLETED', work_cycle: 3 },
  ];
  assert.equal(hasCompletedMissionInCycle(history, 4), true);
  assert.equal(hasCompletedMissionInCycle(history, 5), false);
  assert.equal(hasCompletedMissionInCycle(history, undefined), true);
  assert.equal(hasCompletedMissionInCycle([{ status: 'COMPLETED' }], 4), true);
  assert.equal(hasCompletedMissionInCycle([{ status: 'FAILED', work_cycle: 4 }], 4), false);
  assert.equal(hasCompletedMissionInCycle([{ status: 'FAILED', work_cycle: 4 }], 4, true), true,
    'the server summary must cover completed missions outside the displayed history page');
});

test('blocks a clearly too wide pair', () => {
  const at = (latitude: number) => ({ approx_location: { latitude, longitude: 106.7 } });
  assert.equal(tooFarToGroup([at(10.77)], at(10.785)), false);
  assert.equal(tooFarToGroup([at(10.755), at(10.77)], at(10.785)), true);
});
