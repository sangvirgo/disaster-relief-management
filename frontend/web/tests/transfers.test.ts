import test from 'node:test';
import assert from 'node:assert/strict';
import { amount, format, initialCount, states, verbs } from '../src/features/transfers/model.ts';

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
});
