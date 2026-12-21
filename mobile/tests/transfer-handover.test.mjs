import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHandoverCode } from '../src/features/volunteer/utils/transport.ts';

test('carrier scan accepts six digits only, never a public slip identifier', () => {
  assert.equal(isHandoverCode('000037'), true);
  for (const invalid of [123456, undefined, '', 'DC-000037', '00037', '0000037', ' 000037', '000 37', '000037\n']) {
    assert.equal(isHandoverCode(invalid), false);
  }
});
