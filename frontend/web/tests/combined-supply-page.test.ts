import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCombinedSupplyPage } from '../src/features/supply/combinedSupplyPage.ts';
import type { SupplyQueueRow, SupplyStatus } from '../src/features/supply/supplyModel.ts';

test('all-status queue keeps one page bounded and resumes inside the correct status', async () => {
  const data: Record<SupplyStatus, SupplyQueueRow[]> = Object.fromEntries([
    ['READY', 7], ['HANDED_OVER', 5], ['EXPIRED', 0], ['CANCELLED', 2],
  ].map(([status, count]) => [status, Array.from({ length: Number(count) }, (_, index) => ({ id: `${status}-${index}`, status }))])) as Record<SupplyStatus, SupplyQueueRow[]>;
  const read = async (status: SupplyStatus, cursor: string, limit: number) => {
    assert.ok(limit <= 10 && limit > 0);
    const start = Number(cursor || 0), items = data[status].slice(start, start + limit);
    const more = start + items.length < data[status].length;
    return { items, more, ...(more ? { cursor: String(start + items.length) } : {}) };
  };
  const first = await readCombinedSupplyPage('', 10, read);
  assert.equal(first.items.length, 10); assert.equal(first.more, true);
  const next = await readCombinedSupplyPage(first.cursor!, 10, read);
  assert.equal(next.more, false); assert.equal(next.items.length, 4);
  assert.equal(new Set([...first.items, ...next.items].map(row => row.id)).size, 14);
  assert.deepEqual((await readCombinedSupplyPage('', 10, read)).items, first.items);
});

test('all-status queue can cross empty groups without inventing another page', async () => {
  const page = await readCombinedSupplyPage('', 10, async () => ({ items: [], more: false }));
  assert.deepEqual(page, { items: [], more: false });
});
