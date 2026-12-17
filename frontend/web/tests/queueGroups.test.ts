import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupQueuePage } from '../src/features/coordinator/queueGroups.ts';

test('pairs siblings in rescue-first order without moving another group ahead or mutating input', () => {
  const items = ['SPBYDD54S2-2','AAAAAAAAAA','SPBYDD54S2-1','BBBBBBBBBB-2'].map(tracking_code => ({tracking_code}));
  const rows = groupQueuePage(items);
  assert.deepEqual(rows, [
    { ...items[2], groupPosition: 'first' }, { ...items[0], groupPosition: 'last' },
    items[1], { ...items[3], groupPosition: 'partial' },
  ]);
  assert.equal(items[0].tracking_code, 'SPBYDD54S2-2');
});
