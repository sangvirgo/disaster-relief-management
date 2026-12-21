import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHandoverCode } from '../src/features/transfers/model.ts';

test('handover requires exactly six ASCII digits and preserves leading zeros', () => {
  for (const valid of ['000037', '100010', '999999']) assert.equal(isHandoverCode(valid), true);
  for (const invalid of [
    undefined,
    123456,
    null,
    '',
    'DC-000037',
    '00037',
    '0000037',
    ' 000037',
    '000 37',
    '000037\n',
  ]) {
    assert.equal(isHandoverCode(invalid), false);
  }
});
