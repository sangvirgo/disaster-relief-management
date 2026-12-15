import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeReview } from '../src/features/operations/mergeReview.ts';

test('review pages consume each receipt and dispute exactly once in descending order', () => {
  const stream = (ids: number[], cursor: string | null) => {
    const remaining = cursor === null ? [] : ids.slice(Number(cursor));
    const page = remaining.slice(0, 3);
    return {
      items: page.map(id => ({ id })),
      positions: page.map((id, i) => ({
        at: '2026-12-15T00:00:00.0000' + String(id).padStart(2, '0') + 'Z',
        cursor: String(Number(cursor) + i + 1),
      })),
      next_cursor: remaining.length > 3 ? String(Number(cursor) + 3) : null,
    };
  };
  let at = { r: '', d: '' };
  const ids: number[] = [];
  for (let page = 0; page < 6; page++) {
    const result = mergeReview(stream([11, 10, 9, 7, 6, 3, 1], at.r), stream([8, 5, 4, 2], at.d), at, 3);
    ids.push(...result.items.map(row => row.id));
    if (!result.nextCursor) break;
    assert.equal(result.items.length, 3);
    at = JSON.parse(result.nextCursor);
  }
  assert.deepEqual(ids, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
});

test('identical timestamps retain source order and leave the other stream unconsumed', () => {
  const batch = { items: [{ id: 2 }, { id: 1 }], positions: [{ at: '1', cursor: 'a' }, { at: '1', cursor: 'b' }] };
  const res = mergeReview(batch, batch, { r: '', d: '' }, 2);
  assert.deepEqual(res.items.map(row => row.id), [2, 1]);
  assert.deepEqual(JSON.parse(res.nextCursor!), { r: null, d: '' });
});
