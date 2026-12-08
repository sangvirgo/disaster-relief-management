import test from 'node:test';
import assert from 'node:assert/strict';
import { heldReleaseErrors } from '../src/features/operations/heldReleaseValidation.ts';

test('outside-drive item can be released after editor reorders persisted lines', () => {
  const persisted = [
    { item_id: 'blanket', accepted_quantity: '2.000', held_quantity: '2.000' },
    { item_id: 'noodles', accepted_quantity: '15.000', held_quantity: '0.000' },
  ];
  assert.deepEqual(heldReleaseErrors([
    { item_id: 'noodles', accepted_quantity: '15', held_quantity: '0' },
    { item_id: 'blanket', accepted_quantity: '4', held_quantity: '0' },
  ], persisted), {});
});

test('reordering cannot mask a reduction or increase in held stock', () => {
  const errors = heldReleaseErrors([
    { item_id: 'noodles', accepted_quantity: '14', held_quantity: '1' },
    { item_id: 'blanket', accepted_quantity: '3', held_quantity: '1' },
  ], [
    { item_id: 'blanket', accepted_quantity: '2', held_quantity: '2' },
    { item_id: 'noodles', accepted_quantity: '15', held_quantity: '0' },
  ]);
  assert.ok(errors['0.accepted_quantity']);
  assert.ok(errors['0.held_quantity']);
  assert.equal(errors['1.accepted_quantity'], undefined);
});
