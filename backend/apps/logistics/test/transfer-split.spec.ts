import { describe, it, expect } from '@jest/globals';
import type { EntityManager } from 'typeorm';
import type { Transfer } from '../src/transfers/transfer-rules';
import { selectSources, validateAllocation } from '../src/transfers/transfer-split';

const line = (item_id: string, quantity: string) => ({ item_id, quantity });
const stock = (id: string, w: string, r: string) => ({
  id,
  eligible: true,
  lines: [
    { item_id: 'water', available: w },
    { item_id: 'rice', available: r },
  ],
});
const candidates = [stock('A', '350', '0'), stock('B', '500', '1.001'), stock('C', '80', '1.001')];
const request = () =>
  ({
    id: 'original',
    code: 'DC-01',
    group_code: 'DC-01',
    destination_warehouse_id: 'D',
    version: 2,
    lines: [
      { ...line('water', '500'), unit_scale: 0 },
      { ...line('rice', '1.001'), unit_scale: 3 },
    ],
  }) as Transfer;
const allocation = (source_warehouse_id: string, ...lines: { item_id: string; quantity: string }[]) => ({ source_warehouse_id, lines });
const a = allocation('A', line('water', '350'));
const b = allocation('B', line('water', '150'), line('rice', '1.001'));
const split = { expected_version: 2, allocations: [a, b] };

describe('Transfer allocation', () => {
  it('keeps the full-stock single warehouse contract', () => {
    expect(validateAllocation(request(), { expected_version: 2, source_warehouse_id: 'B' }, candidates)).toHaveLength(1);
    expect(() => validateAllocation(request(), { expected_version: 2, source_warehouse_id: 'A' }, candidates)).toThrow();
  });
  it('accepts exact decimal totals and rejects mixed input forms', () => {
    const multi = {
      ...split,
      allocations: [a, allocation('B', line('water', '150'), line('rice', '0.999')), allocation('C', line('rice', '0.002'))],
    };
    expect(validateAllocation(request(), multi, candidates)).toEqual(multi.allocations);
    expect(() => validateAllocation(request(), { ...split, source_warehouse_id: 'B' }, candidates)).toThrow();
  });
  it('refuses duplicate, missing, over, under, stale, ineligible, wrong-unit and unknown lines', () => {
    for (const allocations of [
      [a, a, b],
      [a],
      [a, allocation('B', line('water', '149'), line('rice', '1.001'))],
      [a, allocation('B', line('water', '151'), line('rice', '1.001'))],
      [a, allocation('B', line('water', '50'), line('water', '100'), line('rice', '1.001'))],
      [allocation('A', line('water', '351')), allocation('B', line('water', '149'), line('rice', '1.001'))],
      [a, allocation('B', line('water', '150.1'))],
      [a, b, allocation('C', line('unknown', '1'))],
      [a, b, allocation('C', line('rice', '0'))],
      [a, b, allocation('D', line('water', '1'))],
    ])
      expect(() => validateAllocation(request(), { ...split, allocations }, candidates)).toThrow();
    expect(() =>
      validateAllocation(
        request(),
        split,
        candidates.map((c) => ({ ...c, eligible: false })),
      ),
    ).toThrow();
  });
  it('refuses stock that changed at lock time before writing any slip', async () => {
    const db = {
      query: async (sql: string) => {
        if (sql.includes('FROM warehouse')) return [{}, {}, {}];
        if (sql.includes('lock_transfer_stock')) return [{ available: false }];
        throw Error('unexpected write');
      },
    } as EntityManager;
    await expect(selectSources(db, request(), split, candidates, 'manager')).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  });
  it('reuses original slip, moves existing lines once and records the undivided demand', async () => {
    const writes: unknown[][] = [];
    const db = {
      query: async (sql: string, args: unknown[]) => {
        if (sql.includes('FROM warehouse')) return [{}, {}, {}];
        if (sql.includes('lock_transfer_stock')) return [{ available: true }];
        writes.push(args);
        if (sql.includes('INSERT INTO stock_transfer\n')) return [{ id: 'second', code: 'DC-02' }];
        return [];
      },
    } as EntityManager;
    const original = request();
    await selectSources(db, original, split, candidates, 'manager');
    expect(original.source_warehouse_id).toBe('A');
    expect(writes).toContainEqual(['original', 'water', 'original', '350']);
    expect(writes).toContainEqual(['original', 'rice', 'second', '1.001']);
    expect(writes).toContainEqual(['second', 'water', '150']);
    expect(writes.at(-1)?.[2]).toEqual({ version: 2, lines: request().lines });
    const reduced = { ...original, lines: [{ ...original.lines[0]!, quantity: '350' }] };
    expect(() => validateAllocation(reduced, split, candidates)).toThrow();
  });
});
