import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowClientValidation } from '../src/features/citizen/sosFormValidation.ts';
import { getPhoneFormatError } from '../src/features/citizen/contactPhone.ts';

test('shows a client validation message after touch or submit, not on initial render', () => {
  assert.equal(shouldShowClientValidation(false, false), false);
  assert.equal(shouldShowClientValidation(true, false), true);
  assert.equal(shouldShowClientValidation(false, true), true);
});

test('rejects repeated digits after phone formatting is removed', () => {
  assert.equal(getPhoneFormatError('0000000000'), 'Số điện thoại không được chỉ gồm một chữ số lặp lại.');
  assert.equal(getPhoneFormatError(' +99 (99) 99-99 '), 'Số điện thoại không được chỉ gồm một chữ số lặp lại.');
  assert.equal(getPhoneFormatError('0901234567'), undefined);
  assert.equal(getPhoneFormatError('+84 912-345-678'), undefined);
});
