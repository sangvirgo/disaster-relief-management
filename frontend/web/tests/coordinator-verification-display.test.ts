import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { reportModeLabel, ruleSuggestedPriority } from '../src/features/coordinator/verificationDisplay.ts';
import { rankDispatchCandidates } from '../src/features/coordinator/dispatchRules.ts';

const coordinator = readFileSync(new URL('../src/features/coordinator/Coordinator.tsx', import.meta.url), 'utf8');
const externalTeams = readFileSync(new URL('../src/features/coordinator/ExternalTeamsPanel.tsx', import.meta.url), 'utf8');
const planner = readFileSync(new URL('../src/features/coordinator/MissionPlanner.tsx', import.meta.url), 'utf8');

test('shows the form used for each report mode and maps the rules independently of AI', () => {
  assert.equal(reportModeLabel('SELF'), 'Tự báo');
  assert.equal(reportModeLabel('PROXY'), 'Báo hộ người thân');
  assert.equal(ruleSuggestedPriority('ELEVATED'), 'P3');
  assert.equal(ruleSuggestedPriority('STANDARD'), 'P4');
  assert.equal(ruleSuggestedPriority(null), undefined);
});

test('duplicate confirmation contains the reason and target in one dialog', () => {
  const duplicateForm = coordinator.slice(coordinator.indexOf("title: 'Xác nhận đánh dấu trùng'"), coordinator.indexOf('canonical_request_id: candidate.id'));
  assert.match(duplicateForm, /heading:.*detail\.tracking_code.*candidate\.tracking_code/u);
  assert.match(duplicateForm, /name: 'reason'/u);
  assert.doesNotMatch(duplicateForm, /warning:/u);
});

test('the route-and-dispatch button submits automatic offering for either team reporting mode', () => {
  assert.match(coordinator, /Tính tuyến và giao/u);
  assert.match(coordinator, /rankedCandidates = rankDispatchCandidates\(dispatchCandidates \?\? \[\]\)/u);
  assert.match(planner, /if \(team\.suggested\) void create\(team\)/u);
  assert.match(planner, /auto_offer: true/u);
  assert.match(planner, /draft.status === 'READY' && !draft.auto_offer/u);
  assert.doesNotMatch(planner, /act\('retry-route'\)/u);
});

test('the shared team list filters by reporting mode and pages the external directory in the same table', () => {
  assert.match(coordinator, /\[includeDistant, setIncludeDistant\] = useState\(false\)/u);
  assert.match(externalTeams, /!includeDistant \? \{ nearby_only: 'true'/u);
  assert.match(coordinator, /Hiện cả đội cách SOS hơn 10 km/u);
  assert.match(coordinator, /<ListNav page=\{externalDirectory\.page\}/u);
  assert.match(coordinator, /team\.reporting_mode === teamFilter/u);
  assert.doesNotMatch(coordinator, /<ExternalTeamsPanel/u);
});

test('the shared team list puts app teams first and preserves server order within each reporting mode', () => {
  const teams = ['COORDINATOR', 'APP', 'COORDINATOR', 'APP'].map((reporting_mode, id) => ({ id, team: { reporting_mode } }));
  assert.deepEqual(rankDispatchCandidates(teams).map(({ id }) => id), [1, 3, 0, 2]);
  assert.deepEqual(teams.map(({ id }) => id), [0, 1, 2, 3]);
});

import * as state from '../src/features/coordinator/verificationDisplay.ts';
test('an unknown count and AI zero do not require a count review', () => {
  assert.equal(state.countNeedsReview(null, 0), false);
  assert.equal(state.countNeedsReview(2, 3), true);
});
