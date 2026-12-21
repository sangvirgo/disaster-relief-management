import test from 'node:test';
import assert from 'node:assert/strict';
import { planAllocations } from '../src/features/transfers/allocation.ts';
import type { Line, Source } from '../src/features/transfers/model.ts';

const raincoats = { item_id: 'coat', quantity: '500', unit_scale: 0 } as Line;
const warehouses: Source[] = Array.from({ length: 8 }, (_, i) => ({
  id: String(i),
  name: 'Kho ' + i,
  distance_km: i + 1,
  approximate: false,
  eligible: true,
  lines: [{ item_id: 'coat', available: '80', suggested: String(i < 6 ? 80 : i === 6 ? 20 : 0) }],
}));

test('500 raincoats across seven nearest warehouses, excluding unused warehouses', () => {
  const plan = planAllocations([raincoats], warehouses, {});
  assert.ok(plan.valid);
  assert.deepEqual(
    plan.allocations.map((a) => a.lines[0].quantity),
    ['80', '80', '80', '80', '80', '80', '20']
  );
  assert.equal(plan.plans[0].gap, 0);
});
test('manual edits can rebalance but cannot exceed stock or change totals', () => {
  const plan = (coat: Record<string, string>) => planAllocations([raincoats], warehouses, { coat });
  assert.equal(plan({ '6': '19' }).plans[0].gap, 1);
  assert.equal(plan({ '6': '21' }).valid, false);
  assert.equal(plan({ '0': '81', '6': '19' }).valid, false);
  assert.equal(plan({ '0': '79.5', '6': '20.5' }).valid, false);
  const changed = plan({ '0': '0', '7': '80' });
  assert.ok(changed.valid);
  assert.deepEqual(
    changed.allocations.map((a) => a.source_warehouse_id),
    ['1', '2', '3', '4', '5', '6', '7']
  );
});
test('show shortage when stock is blocked or exhausted', () => {
  const plan = planAllocations(
    [raincoats],
    warehouses.map((s, i) =>
      i === 6
        ? { ...s, eligible: false }
        : i === 7
          ? { ...s, lines: [{ item_id: 'coat', available: '0', suggested: '0' }] }
          : s
    ),
    {}
  );
  assert.equal(plan.plans[0].rows.length, 6);
  assert.equal(plan.plans[0].shortage, 20);
  assert.equal(plan.valid, false);
});
test('decimal quantities are reconciled by item and grouped under one warehouse', () => {
  const rice = { item_id: 'rice', quantity: '0.3', unit_scale: 1 } as Line;
  const plan = planAllocations(
    [raincoats, rice],
    warehouses.map((s, i) =>
      i > 1
        ? s
        : {
            ...s,
            lines: [
              ...s.lines,
              { item_id: 'rice', available: '0.2', suggested: i ? '0.2' : '0.1' },
            ],
          }
    ),
    {}
  );
  assert.ok(plan.valid);
  assert.equal(plan.allocations[0].lines.length, 2);
  assert.equal(plan.plans[1].gap, 0);
});
