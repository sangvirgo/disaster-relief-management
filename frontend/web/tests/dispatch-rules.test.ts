import assert from 'node:assert/strict';
import test from 'node:test';
import * as dispatchRules from '../src/features/coordinator/dispatchRules.ts';
const { blockedBySecondP1, tooFarToGroup, usesRoute } = dispatchRules;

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

test('orders external teams by assignability, position distance, then missing skills', () => {
  const sort = (dispatchRules as typeof dispatchRules & {
    sortExternalTeams?: (teams: Team[], missionTeamIds?: ReadonlySet<string>) => Team[];
  }).sortExternalTeams;
  assert.equal(typeof sort, 'function');
  if (!sort) return;
  type Team = {
    id: string; name: string; version: number; status: 'ACTIVE' | 'INACTIVE';
    availability: 'AVAILABLE' | 'UNAVAILABLE'; reporting_mode: 'COORDINATOR';
    busy?: boolean; distance_m?: number; skill_eligible?: boolean;
    external_contact_note?: string | null; position: { age_s: number } | null;
  };
  const makeTeam = (id: string, changes: Partial<Team> = {}): Team => ({
    id, name: id, version: 1, status: 'ACTIVE', availability: 'AVAILABLE', reporting_mode: 'COORDINATOR',
    distance_m: 5_000, skill_eligible: true, position: { age_s: 60 }, ...changes,
  });
  const teams = [
    makeTeam('far-position', { distance_m: 300_000, position: { age_s: 60 } }),
    makeTeam('missing-skill', { distance_m: 1_000, skill_eligible: false }),
    makeTeam('nearest-needs-position', { distance_m: 7_000, position: { age_s: 2_000 } }),
    makeTeam('assignable', { distance_m: 4_000 }),
    makeTeam('unavailable', { availability: 'UNAVAILABLE' }),
  ];
  assert.deepEqual(sort(teams).map(team => team.id), [
    'assignable', 'nearest-needs-position', 'far-position', 'missing-skill', 'unavailable',
  ]);
});
