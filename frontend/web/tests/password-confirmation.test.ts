import test from 'node:test';
import assert from 'node:assert/strict';
import { getPasswordConfirmationError } from '../src/auth/passwordConfirmation.ts';

test('requires an exact confirmation without trimming the password', () => {
  const password = 'An-toan!2026 ';
  assert.equal(getPasswordConfirmationError(password, ''), 'Vui lòng nhập lại mật khẩu.');
  assert.equal(getPasswordConfirmationError(password, password.trim()), 'Mật khẩu xác nhận chưa khớp.');
  assert.equal(getPasswordConfirmationError(password, password), undefined);
});
