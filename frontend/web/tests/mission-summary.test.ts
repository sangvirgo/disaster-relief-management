import test from 'node:test';
import assert from 'node:assert/strict';
import { completedMissionNotice, rescueNeedLabel } from '../src/features/coordinator/missionSummary.ts';

test('describes delivery completion without saying rescue was completed', () => {
  const message = completedMissionNotice('DELIVERY', true);
  assert.match(message, /giao hàng cứu trợ/);
  assert.doesNotMatch(message, /hoàn thành nhiệm vụ cứu hộ/);
  assert.match(message, /nhu cầu vật tư được theo dõi riêng/);
});

test('distinguishes no rescue need from an undeclared rescue need', () => {
  assert.equal(rescueNeedLabel(false), 'Không cần');
  assert.equal(rescueNeedLabel(null), 'Chưa khai báo');
  assert.equal(rescueNeedLabel(true), 'Cần cứu hộ');
});
