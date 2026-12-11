import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = (name: string) => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');

test('dispatch offers the team line alongside the separate leader contact', () => {
  const view = source('features/coordinator/Coordinator.tsx');
  assert.ok(view.includes('<TeamPhone phone={candidate.team.contact_phone}'));
  assert.ok(view.includes('candidate.leader_name') && view.includes('candidate.leader_phone'));
  assert.ok(view.includes('dispatchLeadContact(candidate.team.reporting_mode'));
});

test('external dispatch shows an actual leader when present and the team contact otherwise', async () => {
  const { dispatchLeadContact } = await import('../src/features/coordinator/dispatchLeadContact.ts');
  assert.deepEqual(dispatchLeadContact('COORDINATOR', null, null, '0912345678'), {
    label: 'Đầu mối đội ngoài hệ thống', leaderPhone: null, teamPhone: '0912345678',
    showMissingLeaderPhone: false, showTeamPhone: true,
  });
  assert.deepEqual(dispatchLeadContact('COORDINATOR', 'Đội trưởng', '0987654321', '0912345678'), {
    label: 'Đội trưởng', leaderPhone: '0987654321', teamPhone: '0912345678',
    showMissingLeaderPhone: false, showTeamPhone: true,
  });
  assert.deepEqual(dispatchLeadContact('APP', 'Đội trưởng', null, '0912345678'), {
    label: 'Đội trưởng', leaderPhone: null, teamPhone: null,
    showMissingLeaderPhone: false, showTeamPhone: false,
  });
});

test('changing the campaign picker origin clears its origin-bound cursor before refetching', async () => {
  const view = source('features/coordinator/AttachCampaignPopup.tsx');
  assert.ok(view.includes('campaignCursorForOrigin(cursor, previousOrigin.current, originKey)'));
  const { campaignCursorForOrigin } = await import('../src/features/coordinator/campaignPickerState.ts');
  assert.equal(campaignCursorForOrigin('next-page', '10,106', '11,107'), '');
  assert.equal(campaignCursorForOrigin('next-page', '10,106', '10,106'), 'next-page');
});

test('a selected active mission quietly refreshes and stops after cancellation', () => {
  const view = source('features/volunteer/Volunteer.tsx');
  const effect = view.slice(view.indexOf('// Load mission details on selection'), view.indexOf('missionCardRef.current?.scrollIntoView'));
  assert.ok(effect.includes('setTimeout') && effect.includes('clearTimeout'));
  assert.ok(effect.includes('shouldPollMissionDetail(detail.is_routed, detail.status)'));
});

test('non-routed mission details poll only while the mission is active', async () => {
  const { shouldPollMissionDetail } = await import('../src/features/volunteer/missionDetailPolling.ts');
  assert.equal(shouldPollMissionDetail(false, 'ACCEPTED'), true);
  assert.equal(shouldPollMissionDetail(false, 'EN_ROUTE'), true);
  assert.equal(shouldPollMissionDetail(false, 'CANCELLED'), false);
  assert.equal(shouldPollMissionDetail(true, 'ACCEPTED'), false);
  assert.equal(shouldPollMissionDetail(undefined, 'ACCEPTED'), true);
});

test('editing an untouched draft objective clears it and hides unexpected runtime errors', async () => {
  const campaign = source('features/coordinator/Campaigns.tsx');
  assert.ok(campaign.includes('objective: campaignObjective(values.objective)'));
  assert.ok(!source('components/CommandForm.tsx').includes("setMessage(cause instanceof Error ? cause.message"));
  assert.ok(source('features/catalog/CreateItemForm.tsx').includes('throw new Error(problem)'));
  const { commandFailureMessage } = await import('../src/components/commandFailureMessage.ts');
  assert.equal(commandFailureMessage(new Error('Từ khóa đã tồn tại.')), 'Từ khóa đã tồn tại.');
  assert.equal(commandFailureMessage(Object.assign(new Error('Số lượng vượt giới hạn.'), { code: 'QUANTITY_OVER_LIMIT', status: 400 })), 'Số lượng vượt giới hạn.');
  assert.equal(commandFailureMessage(new Error("Cannot read properties of undefined (reading 'trim')")), "Cannot read properties of undefined (reading 'trim')");
  assert.equal(commandFailureMessage(new TypeError("Cannot read properties of undefined (reading 'trim')")), 'Thao tác chưa được xác nhận.');
  assert.equal(commandFailureMessage(new ReferenceError('failure')), 'Thao tác chưa được xác nhận.');
  const { campaignObjective } = await import('../src/features/coordinator/campaignObjective.ts');
  assert.equal(campaignObjective(undefined), null);
  assert.equal(campaignObjective('   '), null);
  assert.equal(campaignObjective('  Mục tiêu  '), 'Mục tiêu');
});

test('the warehouse pickup hint uses the actual action for a pending or en-route stop', async () => {
  const model = await import('../src/features/coordinator/routedMissionState.ts');
  assert.equal(model.routeTravelAction?.('PENDING', 1), 'Đi đến điểm 1');
  assert.equal(model.routeTravelAction?.('EN_ROUTE', 2), 'Đã đến điểm 2');
  assert.equal(model.routeTravelAction?.('ON_SCENE', 2), undefined);
});

test('dispatch keeps the score column and explains its order in one sentence', () => {
  const view = source('features/coordinator/Coordinator.tsx');
  assert.ok(view.includes('candidate.fit_score'));
  assert.ok(view.includes('Đội trong dải ưu tiên xếp trước theo điểm, đội ngoài dải xếp theo khoảng cách; SOS P1 chỉ theo khoảng cách'));
  assert.ok(view.includes('SOS chỉ cần hàng ưu tiên đội có thể nhận hàng từ kho.'));
  assert.ok(source('styles/current-refinement.css').includes('.fit-score--high'));
});

test('a coordinator can see what unlocks routing for an alternative team', () => {
  const view = source('features/coordinator/MissionPlanner.tsx');
  assert.ok(view.includes('Nhập lý do chọn đội khác để tính tuyến.'));
  assert.ok(view.includes('aria-describedby={requiresOverride && !overrideReason ? overrideHintId : undefined}'));
});

test('team phone validation and submission use the same compact number', async () => {
  const phone = await import('../src/features/teams/teamPhone.ts').catch(() => ({}));
  assert.equal(phone.normalizeTeamPhone?.(' 0912 345 678 '), '0912345678');
  assert.equal(phone.normalizeTeamPhone?.('+84 912 345 678'), '+84912345678');
  assert.equal(phone.validTeamPhone?.(' 0912 345 678 '), true);
  assert.equal(phone.validTeamPhone?.('0912 x45 678'), false);
});

test('startup expiry shows a non-blocking notice and active expiry keeps the login modal', () => {
  const view = source('main.tsx');
  assert.ok(view.includes('hadSignedInSession()'));
  assert.ok(view.includes("mode === 'login' && expired"));
  const enterGuest = view.slice(view.indexOf('const enterGuest ='), view.indexOf('if (!hasSessionHint())'));
  assert.ok(enterGuest.includes('setExpiredLogin(true)'));
  assert.ok(enterGuest.includes('if (!expired) setShowAuthModal(true)'));
  assert.ok(enterGuest.includes('rememberSignedInSession(true)'));
  assert.ok(view.includes('enterGuest(hadSignedInSession())'));
  const resetSession = view.slice(view.indexOf('function resetSession'), view.indexOf('function routeAfterLogin'));
  assert.ok(resetSession.includes('if (!openLogin) rememberSignedInSession(false)'));
  assert.ok(resetSession.includes('setShowAuthModal(openLogin)'));
  assert.ok(view.includes('Phiên đăng nhập đã hết hạn'));
  assert.ok(view.includes('Đăng nhập'));
});
