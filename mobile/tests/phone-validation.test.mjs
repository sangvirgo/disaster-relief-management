import test from 'node:test';
import assert from 'node:assert/strict';
import { getPhoneFormatError, isValidPhone } from '../src/utils/formValidation.ts';

test('rejects repeated-digit phone numbers with a Vietnamese field error', () => {
  assert.equal(getPhoneFormatError('0000000000'), 'Số điện thoại không được chỉ gồm một chữ số lặp lại.');
  assert.equal(isValidPhone(' +99 (99) 99-99 '), false);
  assert.equal(isValidPhone('0901234567'), true);
  assert.equal(isValidPhone('+84 912-345-678'), true);
});
