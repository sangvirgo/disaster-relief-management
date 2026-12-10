import test from 'node:test';
import assert from 'node:assert/strict';
import { noticeSubtitle, noticeTitle } from '../src/features/volunteer/noticeDisplay.ts';

test('uses the event label for status notices and distinct labels for notice types', () => {
  assert.equal(noticeTitle('REQUEST_STATUS_CHANGED', 'REQUEST_TRIAGED'), 'Đã xác định mức ưu tiên');
  assert.notEqual(noticeTitle('CAMPAIGN_MATCH_CONFLICT'), 'Có cập nhật mới');
  assert.notEqual(noticeTitle('MISSION_ROUTE_FAILED'), noticeTitle('MISSION_ROUTE_READY'));
});

test('has Vietnamese titles for notice types emitted by the response API', () => {
  const noticeTypes = [
    'CLAIM_TAKEN_OVER', 'CAMPAIGN_MATCH_CONFLICT', 'DUPLICATE_ORPHANED', 'MISSION_FAILED',
    'MISSION_OFFERED', 'MISSION_OFFER_OVERDUE', 'MISSION_ROUTE_FAILED', 'MISSION_ROUTE_READY',
    'REQUEST_OVERDUE', 'REQUEST_STATUS_CHANGED', 'REQUEST_REPORTER_OUTCOME',
  ];
  for (const noticeType of noticeTypes) {
    assert.notEqual(noticeTitle(noticeType), 'Có cập nhật mới', `${noticeType} should have Vietnamese copy`);
  }
});

test('distinguishes safe and mistaken SOS reports in coordinator notices', () => {
  assert.equal(noticeTitle('REQUEST_REPORTER_OUTCOME', 'REPORTER_SAFE'), 'Người báo cho biết đã an toàn');
  assert.equal(noticeTitle('REQUEST_REPORTER_OUTCOME', 'REPORTER_SENT_BY_MISTAKE'), 'Người báo cho biết đã gửi nhầm SOS');
});

test('labels every SOS status code used by status notices', () => {
  const textCodes = [
    'REQUEST_VERIFYING', 'REQUEST_VERIFIED', 'REQUEST_TRIAGED', 'REQUEST_REJECTED',
    'REQUEST_RESOLVED', 'REQUEST_CANCELLED', 'REQUEST_CLOSED', 'REQUEST_STATUS_CHANGED', 'DUPLICATE_ORPHANED',
  ];
  for (const textCode of textCodes) {
    assert.notEqual(noticeTitle('REQUEST_STATUS_CHANGED', textCode), 'Có cập nhật mới', `${textCode} should have Vietnamese copy`);
  }
});

test('puts an available SOS code in the notice subtitle', () => {
  assert.equal(noticeSubtitle({
    tracking_code: 'SOS-2026-000123',
    request_id: 'request-id',
    mission_id: 'mission-id',
  }, () => 'Nhiệm vụ 123'), 'Mã SOS: SOS-2026-000123 · Nhiệm vụ 123');
  assert.equal(noticeSubtitle({ request_id: 'request-id' }, () => ''), 'Hồ sơ SOS');
});
