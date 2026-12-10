import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTrackingCode, trackingLocationChanged } from '../src/features/citizen/trackingInput.ts';
import { supplementChanges } from '../src/features/coordinator/supplementChanges.ts';

test('tracking code is trimmed before the ten-character limit', () => {
  assert.equal(normalizeTrackingCode('  step000007  '), 'STEP000007');
  assert.equal(normalizeTrackingCode('STEP0000078'), 'STEP000007');
  assert.equal(normalizeTrackingCode(' step '), 'STEP');
});

test('the existing pin only counts as a new location if its coordinates differ', () => {
  const baseline = { longitude: 105.82, latitude: 21.03 };
  assert.equal(trackingLocationChanged({ ...baseline }, baseline), false);
  assert.equal(trackingLocationChanged(null, baseline), false);
  assert.equal(trackingLocationChanged({ ...baseline, latitude: 21.05 }, baseline), true);
});

test('coordinators can compare earlier report values with new values', () => {
  assert.deepEqual(supplementChanges({
    reported_facts: { expected_version: 4, description: 'Nước đã dâng thêm.', people_affected: null },
    previously_reported: { description: 'Có người mắc kẹt.', people_affected: 2 },
  }), [
    { field: 'description', label: 'Mô tả tình hình', previous: 'Có người mắc kẹt.', current: 'Nước đã dâng thêm.' },
    { field: 'people_affected', label: 'Số người cần hỗ trợ', previous: '2', current: 'Chưa rõ' },
  ]);
});

test('existing supplements missing a previous value still show the reported change', () => {
  assert.deepEqual(supplementChanges({ reported_facts: { reporter_declared_danger: true } }), [
    { field: 'reporter_declared_danger', label: 'Có nguy hiểm tính mạng', current: 'Có' },
  ]);
});
