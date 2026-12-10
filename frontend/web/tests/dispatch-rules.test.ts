import assert from 'node:assert/strict';
import test from 'node:test';
import { blockedBySecondP1, canAssignExternalTeam, tooFarToGroup, usesRoute } from '../src/features/coordinator/dispatchRules.ts';

const delivery = { campaign_id: 'c', needs_rescue: false, needs_relief_supplies: true };
const rescue = { campaign_id: 'c', needs_rescue: true, needs_relief_supplies: false };
const combined = { campaign_id: 'c', needs_rescue: true, needs_relief_supplies: true };

test('routes only deliveries and groups', () => {
  assert.equal(usesRoute(delivery, 1, false), true);
  assert.equal(usesRoute(delivery, 1, true), false);
  assert.equal(usesRoute(rescue, 1, false), false);
  assert.equal(usesRoute(combined, 1, false), false);
  assert.equal(usesRoute(rescue, 2, false), true);
  assert.equal(usesRoute({ ...delivery, needs_rescue: null }, 1, false), false);
  assert.equal(usesRoute({ ...delivery, campaign_id: null }, 1, false), false);
});

test('allows one P1 per mission', () => {
  assert.equal(blockedBySecondP1([{ priority: 'P1' }], { priority: 'P1' }), true);
  assert.equal(blockedBySecondP1([{ priority: 'P1' }], { priority: 'P2' }), false);
  assert.equal(blockedBySecondP1([{ priority: 'P3' }], { priority: 'P1' }), false);
});

test('blocks a clearly too wide pair', () => {
  const at = (latitude: number) => ({ approx_location: { latitude, longitude: 106.7 } });
  assert.equal(tooFarToGroup([at(10.77)], at(10.785)), false);
  assert.equal(tooFarToGroup([at(10.755), at(10.77)], at(10.785)), true);
});

test('external teams exposed by the wider distance filter still need a recent nearby position and contact', () => {
  const team = {
    id: 'external', status: 'ACTIVE', availability: 'AVAILABLE', external_contact_note: 'Bộ đàm',
    distance_m: 10_000, skill_eligible: true, position: { age_s: 1_800 },
  } as const;
  assert.equal(canAssignExternalTeam(team), true);
  assert.equal(canAssignExternalTeam({ ...team, distance_m: 10_001 }), false);
  assert.equal(canAssignExternalTeam({ ...team, position: { age_s: 1_801 } }), false);
  assert.equal(canAssignExternalTeam({ ...team, external_contact_note: '' }), false);
  assert.equal(canAssignExternalTeam({ ...team, busy: true }), false);
  assert.equal(canAssignExternalTeam({ ...team, skill_eligible: false }), false);
  assert.equal(canAssignExternalTeam(team, true), false);
});
