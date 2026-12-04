import test from 'node:test';
import assert from 'node:assert/strict';
import { displayHandle, displayUsername, isGoogleAutoUsername } from '../src/i18n/labels.ts';

test('formats auto-generated Google usernames as Vietnamese login label', () => {
  const auto = 'g_f8289c76e74ec04bca5af502';
  assert.equal(isGoogleAutoUsername(auto), true);
  assert.equal(displayUsername(auto), 'Đăng nhập Google');
  assert.equal(displayHandle(auto), 'Đăng nhập Google');
});

test('preserves normal usernames and fallbacks unchanged', () => {
  assert.equal(isGoogleAutoUsername('coord1'), false);
  assert.equal(isGoogleAutoUsername('g_short'), false);
  assert.equal(displayUsername('coord1'), 'coord1');
  assert.equal(displayHandle('coord1'), '@coord1');
  assert.equal(displayUsername(''), '—');
  assert.equal(displayUsername(null, 'Người dùng'), 'Người dùng');
  assert.equal(displayHandle(undefined), '');
});
