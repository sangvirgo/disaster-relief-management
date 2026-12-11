import assert from 'node:assert/strict';
import test from 'node:test';
import { outcomeMessageForStatus } from '../src/features/citizen/trackingOutcomeMessage.ts';

test('reporter outcome copy reflects a final SOS state', () => {
  assert.equal(outcomeMessageForStatus('RESOLVED'), 'SOS đã được giải quyết.');
  assert.equal(outcomeMessageForStatus('CLOSED'), 'Điều phối viên đã kết thúc xử lý hồ sơ.');
  assert.equal(outcomeMessageForStatus('CANCELLED'), 'SOS đã được hủy.');
  assert.equal(outcomeMessageForStatus('REJECTED'), 'Yêu cầu SOS đã bị từ chối.');
  assert.equal(outcomeMessageForStatus('DUPLICATE'), 'Yêu cầu SOS đã được xác định là trùng lặp.');
});

test('reporter outcome copy keeps the review notice while the SOS is open', () => {
  assert.equal(
    outcomeMessageForStatus('TRIAGED'),
    'Điều phối viên sẽ kiểm tra trước khi kết thúc hồ sơ hoặc hủy SOS.'
  );
});
