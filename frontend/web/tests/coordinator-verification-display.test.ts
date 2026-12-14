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

test('the route-and-dispatch button submits automatic offering for either team reporting mode', () => {
  assert.match(coordinator, /Tính tuyến và giao/u);
  assert.match(coordinator, /rankedCandidates = dispatchCandidates \?\? \[\]/u);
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

test('reassignment uses the server suggestion and keeps previously declining teams visible', () => {
  assert.match(coordinator, /rankedCandidates\.find\(candidate => candidate\.suggested\)/u);
  assert.match(coordinator, /candidate\.declined_for_request && <small/u);
  assert.match(coordinator, /Chưa có đội thay thế phù hợp/u);
  assert.match(planner, /draft\.status !== 'FAILED' \|\| !dispatchRefreshCodes\.includes\(draft\.error_code/u);
  assert.match(planner, /refreshedConflict\.current = revision;\s*onStale\?\.\(\);/u);
});

import * as state from '../src/features/coordinator/verificationDisplay.ts';
test('an unknown count and AI zero do not require a count review', () => {
  assert.equal(state.countNeedsReview(null, 0), false);
  assert.equal(state.countNeedsReview(2, 3), true);
});
