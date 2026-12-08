import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markSupplyInboxSeen, readSupplyInboxSeen, unreadSupplyInbox } from '../src/app/supplyInboxSeen.ts';

test('unread counts separate delivery and return requests, deduplicate and exclude processed rows', () => {
  const seen = new Set(['request:1']);
  assert.equal(unreadSupplyInbox(['request:1', 'return:1', 'return:1'], seen), 1);
  assert.equal(unreadSupplyInbox(['request:1'], seen), 0);
  assert.equal(unreadSupplyInbox(['request:1', 'request:2'], seen), 1);
});

test('read state is account scoped and survives storage write failures in the same session', () => {
  const values = new Map<string, string>();
  let failWrites = false;
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { if (failWrites) throw new Error('Quota'); values.set(key, value); },
  } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  try {
    markSupplyInboxSeen('operator-a', ['request:1']);
    assert.ok(readSupplyInboxSeen('operator-a').has('request:1'));
    assert.equal(readSupplyInboxSeen('operator-b').size, 0);
    failWrites = true;
    markSupplyInboxSeen('operator-a', ['return:1']);
    assert.ok(readSupplyInboxSeen('operator-a').has('return:1'));
    assert.equal(unreadSupplyInbox(['request:1', 'return:1', 'return:2'], readSupplyInboxSeen('operator-a')), 1);
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
