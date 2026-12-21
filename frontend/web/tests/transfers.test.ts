import test from 'node:test';
import assert from 'node:assert/strict';
import { amount, eventLabel, format, initialCount, quantityDraft, requestQuantityError, states, verbs } from '../src/features/transfers/model.ts';

test('quantity editing rejects text and validates the complete number at item precision', () => {
  for (const draft of ['3a', '3e1', '-3', '3,1.2', 'ba']) assert.equal(quantityDraft('3', draft), '3');
  assert.equal(quantityDraft('3', ''), '');
  assert.equal(quantityDraft('1', '1,'), '1,');
  assert.equal(requestQuantityError('1,5', 0), 'Số lượng phải là số nguyên, ví dụ 1 hoặc 2.');
  assert.equal(requestQuantityError('1'.repeat(32), 0), 'Số lượng không được vượt quá 9.999.');
  assert.equal(requestQuantityError('9999,1', 1), 'Số lượng không được vượt quá 9.999.');
  assert.equal(requestQuantityError('1,555', 2), 'Số lượng chỉ được có tối đa 2 chữ số thập phân.');
  assert.equal(requestQuantityError('1,', 2), 'Vui lòng nhập số lượng hợp lệ, ví dụ 1 hoặc 1,5.');
  assert.equal(requestQuantityError('1,5', 1), '');
  assert.equal(requestQuantityError('9999', 0), '');
  for (const value of ['', '0', '10000', '1.555']) assert.ok(requestQuantityError(value, 2));
});

test('reopening a mismatched pickup preserves the actual team count without changing the destination baseline', () => {
  const line = { quantity: '4', issued_quantity: '3', team_quantity: '2' };
  assert.equal(initialCount(line, true), '2');
  assert.equal(initialCount({ ...line, team_quantity: '0' }, true), '0');
  assert.equal(initialCount({ ...line, team_quantity: null }, true), '3');
  assert.equal(initialCount(line, false), '3');
  assert.equal(initialCount({ ...line, issued_quantity: null }, false), '4');
});

test('transfer quantities preserve product precision and support Vietnamese decimal input', () => {
  assert.equal(amount(' 24,75 ', 2), '24.75');
  assert.equal(amount('5.000', 0), '5');
  assert.equal(amount('9999', 0), '9999');
  assert.equal(amount('1.25', 1), null);
  assert.equal(amount('1.5', 0), null);
  assert.equal(amount('9999.01', 2), null);
  for (const q of ['-2', '10000', '1e3', '', '1 000', '0', 'abc']) assert.equal(amount(q, 2), null);
});
test('explicit zero counts and missing counts remain distinct', () => {
  assert.equal(amount('0', 0, true), '0');
  assert.equal(amount('', 0, true), null);
  assert.equal(format(null), '—');
  assert.equal(format('0'), '0');
});
test('labels cover each transfer state and role action', () => {
  for (const key of ['REQUESTED','SELECTED','RESERVED','ASSIGNED','ACCEPTED','PICKED_UP','IN_TRANSIT','ARRIVED','RECEIVED','DISCREPANCY','RECONCILED','CANCELLED']) assert.ok(states[key]);
  for (const key of ['source','decline','issue','assign','accept','reject','pickup','dispatch','arrive','receive','resolve','cancel']) assert.ok(verbs[key]);
  assert.equal(eventLabel({ action: 'TRANSFER_CREATE', status: 'REQUESTED', reason: null, created_at: '2026-12-21T15:00:00.000Z' }), 'Tạo phiếu điều chuyển');
  assert.equal(eventLabel({ action: 'TRANSFER_DISPATCH', status: 'IN_TRANSIT', reason: null, created_at: '2026-12-21T15:30:00.000Z' }), 'Xuất kho');
  assert.equal(eventLabel({ action: 'TRANSFER_RECEIVE', status: 'RECEIVED', reason: null, created_at: '2026-12-21T15:48:45.000Z' }), 'Nhập kho');
});
