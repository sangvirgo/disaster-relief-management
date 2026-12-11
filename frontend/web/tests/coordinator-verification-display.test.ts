import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { reportModeLabel, ruleSuggestedPriority } from '../src/features/coordinator/verificationDisplay.ts';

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

test('the route-and-dispatch button submits automatic offering for a selected app team', () => {
  assert.match(coordinator, /Tính tuyến và giao/u);
  assert.match(coordinator, /rankedCandidates = \(dispatchCandidates \?\? \[\]\)\.filter.*team\.reporting_mode === 'APP'/u);
  assert.match(coordinator, /renderAssign=/u);
  assert.match(planner, /if \(team\.suggested\) void create\(team\)/u);
  assert.match(planner, /auto_offer: true/u);
  assert.match(planner, /draft.status === 'READY' && !draft.auto_offer/u);
  assert.doesNotMatch(planner, /act\('retry-route'\)/u);
});

test('external dispatch defaults to the nearby filter with an explicit wider view and shared pager', () => {
  assert.match(externalTeams, /\[includeDistant, setIncludeDistant\] = useState\(false\)/u);
  assert.match(externalTeams, /!includeDistant \? \{ nearby_only: 'true'/u);
  assert.match(externalTeams, /Hiện cả đội cách SOS hơn 10 km/u);
  assert.match(externalTeams, /<Pager page=\{list\.page\}/u);
});

import * as state from '../src/features/coordinator/verificationDisplay.ts';
test('an unknown count and AI zero do not require a count review', () => {
  assert.equal(state.countNeedsReview(null, 0), false);
  assert.equal(state.countNeedsReview(2, 3), true);
});
