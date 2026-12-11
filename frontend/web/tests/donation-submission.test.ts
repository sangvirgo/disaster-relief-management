import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearDonationCapability,
  readDonationCapability,
  resumeDeclaration,
  saveDonationCapability,
  type PendingDeclaration,
} from '../src/features/citizen/donationSubmission.ts';

const pending = (): PendingDeclaration<{ id: string }> => ({
  key: 'create-key', secret: 'guest-secret', body: { lines: [] }, driveId: 'drive',
  files: ['one', 'two'].map(name => ({ file: new File(['image'], `${name}.png`, { type: 'image/png' }), key: name, uploaded: false })),
});

test('retry after partial upload retains the declaration, guest secret and failed upload key', async () => {
  const command = pending();
  let creates = 0, announcements = 0, fail = true;
  const uploads: string[] = [];
  const operations = {
    create: async (saved: typeof command) => { creates++; assert.equal(saved.secret, 'guest-secret'); return { id: 'donation' }; },
    onCreated: () => { announcements++; },
    upload: async (result: { id: string }, entry: typeof command.files[number]) => {
      assert.equal(result.id, 'donation'); uploads.push(entry.key);
      if (entry.key === 'two' && fail) throw new Error('Mất kết nối');
    },
  };
  await assert.rejects(resumeDeclaration(command, operations), /Mất kết nối/);
  assert.deepEqual(command.files.map(entry => entry.uploaded), [true, false]);
  fail = false;
  assert.deepEqual(await resumeDeclaration(command, operations), { id: 'donation' });
  assert.equal(creates, 1); assert.equal(announcements, 1);
  assert.deepEqual(uploads, ['one', 'two', 'two']);
});

test('failed creation retries the same command and never starts attachment uploads early', async () => {
  const command = pending();
  const keys: string[] = [];
  let fail = true, uploads = 0;
  const operations = {
    create: async (saved: typeof command) => { keys.push(saved.key); if (fail) throw new Error('Mất kết nối'); return { id: 'donation' }; },
    onCreated: () => {}, upload: async () => { uploads++; },
  };
  await assert.rejects(resumeDeclaration(command, operations));
  assert.equal(uploads, 0); assert.equal(command.result, undefined);
  fail = false; await resumeDeclaration(command, operations);
  assert.deepEqual(keys, ['create-key', 'create-key']); assert.equal(uploads, 2);
});

test('a guest donation capability can be restored from browser storage and cleared after claim', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const id = '44444444-4444-4444-8444-444444444444';
  const secret = 'A'.repeat(43);

  saveDonationCapability(storage, id, secret);
  assert.equal(readDonationCapability(storage, id), secret);

  clearDonationCapability(storage, id);
  assert.equal(readDonationCapability(storage, id), null);
});
