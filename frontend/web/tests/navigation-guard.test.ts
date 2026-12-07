import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canNavigateAway, registerNavigationGuard } from '../src/app/navigationGuard.ts';

test('cancelling departure preserves the current page until unfinished work is cleared', async () => {
  const unregister = registerNavigationGuard(() => false);
  try { assert.equal(await canNavigateAway(), false); }
  finally { unregister(); }
  assert.equal(await canNavigateAway(), true);
});

test('accepting one warning does not bypass another unfinished operation', async () => {
  const calls: string[] = [];
  const removeUpload = registerNavigationGuard(() => { calls.push('upload'); return true; });
  const removeCount = registerNavigationGuard(() => { calls.push('count'); return false; });
  try {
    assert.equal(await canNavigateAway(), false);
    assert.deepEqual(calls, ['upload', 'count']);
  } finally { removeUpload(); removeCount(); }
});

test('awaits asynchronous guards and stops after the first refusal', async () => {
  const calls: string[] = [];
  const removeUpload = registerNavigationGuard(async () => { calls.push('upload'); return true; });
  const removeCount = registerNavigationGuard(async () => { calls.push('count'); return false; });
  const removeLater = registerNavigationGuard(async () => { calls.push('later'); return true; });
  try {
    assert.equal(await canNavigateAway(), false);
    assert.deepEqual(calls, ['upload', 'count']);
  } finally { removeUpload(); removeCount(); removeLater(); }
});
