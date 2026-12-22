import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';
import { formatNoticeDisplay, TIMELINE_EVENT_LABELS } from '../src/constants/labels.ts';
import { normalizeDonationQuantity } from '../src/features/donation/donationQuantity.ts';

const source = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('team notifications never offer reporter access even with an enriched tracking code', () => {
  const tracking_code = 'PRIVATE-TEST';
  const offer = formatNoticeDisplay({ notice_type: 'MISSION_OFFERED', payload: { tracking_code, mission_id: 'm1' } });
  assert.equal(offer.missionId, 'm1');
  assert.equal(offer.trackingCode, undefined);
  assert.doesNotMatch(offer.message, /PRIVATE-TEST|cứu hộ khẩn cấp/);
  const outcome = formatNoticeDisplay({ notice_type: 'REQUEST_REPORTER_OUTCOME', payload: { tracking_code, text_code: 'REPORTER_SAFE' } });
  assert.match(outcome.title, /an toàn/);
  assert.equal(outcome.trackingCode, undefined);
  assert.doesNotMatch(outcome.message, /PRIVATE-TEST/);
  for (const [notice_type, text_code] of [['REQUEST_STATUS_CHANGED', 'REQUEST_NEED_SPLIT'], ['SUPPLEMENT_REVIEWED', 'SUPPLEMENT_ACCEPT']]) {
    const own = formatNoticeDisplay({ notice_type, payload: { tracking_code, text_code } });
    assert.equal(own.trackingCode, tracking_code);
    assert.match(own.message, /PRIVATE-TEST/);
  }
  assert.match(TIMELINE_EVENT_LABELS.REQUEST_REOPENED.title, /mở lại/);
});

test('single and routed supply suggestions use editable quantities without padding', () => {
  for (const name of ['MissionSupplyCard', 'RoutedMissionSection']) {
    const form = source(`../src/features/volunteer/components/${name}.tsx`);
    assert.match(form, /quantity: normalizeQuantityInput\(line.quantity\)/);
  }
  for (const [raw, expected] of [['240.000', '240'], ['0.000', '0'], ['2300.120', '2300.12'], ['0.001', '0.001']]) {
    assert.equal(normalizeDonationQuantity(raw), expected);
  }
});

test('notice totals follow the active account and late polls cannot undo read actions', async () => {
  const { outputText } = ts.transpileModule(source('../src/store/noticeCount.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const api = {};
  let user = { id: 'leader' };
  let resolve;
  const dependencies = {
    zustand: { create(init) {
      const store = createStore(init);
      return Object.assign(selector => selector(store.getState()), store);
    } },
    './authStore': { useAuthStore: { getState: () => ({ user }) } },
    '../api/responseApi': { ResponseApi: { getNotices: () => new Promise(done => { resolve = done; }) } },
  };
  runInNewContext(outputText, { exports: api, require: name => dependencies[name] });
  const first = api.refreshUnreadCount('leader');
  resolve({ items: [{}], unread_count: 12 });
  await first;
  assert.equal(api.useUnreadCount('leader'), 12);
  const late = api.refreshUnreadCount('leader');
  api.updateUnreadCount('leader', count => count - 1);
  resolve({ unread_count: 12 });
  await late;
  assert.equal(api.useUnreadCount('leader'), 11);
  api.updateUnreadCount('leader', 0);
  assert.equal(api.useUnreadCount('leader'), 0);
  api.invalidateNotices('leader');
  assert.equal(api.useNoticeRevision('leader'), 1);
  user = { id: 'other' };
  api.invalidateNotices('leader');
  assert.equal(api.useNoticeRevision('other'), 0);
  api.invalidateNotices('other');
  assert.equal(api.useNoticeRevision('other'), 2);
  api.updateUnreadCount('other', 3);
  api.updateUnreadCount('leader', 10);
  assert.equal(api.useUnreadCount('other'), 3);
});
