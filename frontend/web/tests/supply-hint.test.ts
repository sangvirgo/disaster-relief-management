import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fastTrackSupplyHint, supplyHint } from '../src/features/coordinator/supplyHint.ts';

test('verification reminds the coordinator only while the need stays rescue-only', () => {
  assert.match(supplyHint(['gạo'], 'RESCUE'), /Mô tả có nhắc cần gạo/);
  assert.equal(supplyHint(['gạo'], 'BOTH'), '');
  assert.equal(supplyHint(['gạo'], 'RELIEF'), '');
  assert.equal(supplyHint([], 'RESCUE'), '');
  assert.equal(supplyHint(undefined, 'RESCUE'), '');
});

test('fast-track names the steps that can correct the need', () => {
  assert.match(fastTrackSupplyHint(['gạo'], 'SUBMITTED'), /bấm “Bắt đầu xác minh”, sau đó mở “Thao tác khác”/);
  assert.match(fastTrackSupplyHint(['gạo'], 'VERIFYING'), /Nếu cần hàng, mở “Thao tác khác”/);
  assert.equal(fastTrackSupplyHint(undefined, 'SUBMITTED'), '');
});

test('the reminder is an inline note, never a confirmation step', () => {
  const coordinator = readFileSync(new URL('../src/features/coordinator/Coordinator.tsx', import.meta.url), 'utf8');
  assert.match(coordinator, /hintFor: \(values\) => supplyHint\(/);
  assert.doesNotMatch(coordinator, /warningFor: \(values\) => supplyHint\(/);
});
