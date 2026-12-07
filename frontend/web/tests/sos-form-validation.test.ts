import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowClientValidation } from '../src/features/citizen/sosFormValidation.ts';

test('shows a client validation message after touch or submit, not on initial render', () => {
  assert.equal(shouldShowClientValidation(false, false), false);
  assert.equal(shouldShowClientValidation(true, false), true);
  assert.equal(shouldShowClientValidation(false, true), true);
});
