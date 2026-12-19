import { jest } from '@jest/globals';
import { planVisits, type Inventory } from '../src/missions/route-supply-plan';
import type { RoutePoint } from '../src/missions/route-optimizer';

function sos(id: string, x: number, priority = 'P1', rescue = true, relief = true) {
  return { id, kind: 'SOS' as const, latitude: 0, longitude: x, priority,
    needs_rescue: rescue, needs_relief_supplies: relief };
}
const warehouse = (x: number, qty = 20) => ({
  id: 'W' + x, name: 'Kho ' + x, location: { latitude: 0, longitude: x }, available: { water: String(qty) },
});
function stock(ids: string[], ...warehouses: ReturnType<typeof warehouse>[]): Inventory {
  return { warehouse: warehouses[0]!, candidates: warehouses, targets: ids.map(request_id =>
    ({ request_id, work_cycle: 1, lines: [{ item_id: 'water', quantity: '2' }] })) };
}
const table = async (points: RoutePoint[]) => {
  const x = [0, ...points.map(p => p.longitude)];
  const costs = x.map(a => x.map(b => Math.abs(a - b)));
  return { durations: costs, distances: costs };
};
const mixed = sos('A', 180);
const rescue = sos('B', 200, 'P3', true, false);
const aid = sos('C', 350, 'P2', false);

describe('V2 pickup and rescue planning', () => {
  it('collects on a zero-delay road to a P1, even for one SOS', async () => {
    const plan = await planVisits([mixed], stock(['A'], warehouse(80)), false, table);
    expect(plan.stops.map(p => p.id)).toEqual(['W80', 'A']);
    expect(plan.supplyPlan?.targets).toHaveLength(1);
  });
  it('protects a two-minute gain and drops the only warehouse', async () => {
    const plan = await planVisits([mixed], stock(['A'], warehouse(-60)), false, table);
    expect(plan.stops).toMatchObject([{ id: 'A', deferred_supply: true, needsPickup: false }]);
    expect(plan.supplyPlan).toBeNull();
  });
  it('keeps the second pickup, excludes the rescued household and reaches P3 before the store', async () => {
    const plan = await planVisits([aid, rescue, mixed], stock(['A','C'], warehouse(300)), false, table);
    expect(plan.stops.map(p => p.id)).toEqual(['A','B','W300','C']);
    expect(plan.supplyPlan?.targets.map(t => t.request_id)).toEqual(['C']);
  });
  it('keeps two urgent rescues ahead of a large lower priority group', async () => {
    const plan = await planVisits([{ ...rescue, longitude: 1, people_affected: 10000 }, mixed,
      sos('D', 210, 'P1', true, false)], null, false, table);
    expect(plan.stops.map(p => p.id)).toEqual(['A','D','B']);
  });
  it('protects declared danger when P2 would require a detour', async () => {
    const plan = await planVisits([{ ...rescue, reporter_declared_danger: true }, sos('D', -1, 'P2', true, false)], null, false, table);
    expect(plan.stops[0]?.id).toBe('B');
  });
  it('allows a nearby rescue before a goods-only P1', async () => {
    const plan = await planVisits([{ ...aid, priority: 'P1' }, rescue], stock(['C'], warehouse(300)), false, table);
    expect(plan.stops.map(p => p.id)).toEqual(['B','W300','C']);
  });
  it('takes partial stock when the complete warehouse imposes a long detour', async () => {
    const plan = await planVisits([aid, sos('D', 360, 'P2', false)], stock(['C','D'], warehouse(30, 2), warehouse(1700)), false, table);
    expect(plan.supplyPlan?.warehouse.id).toBe('W30');
    expect(plan.stops.filter(p => p.needsPickup).map(p => p.coverage)).toEqual([0.5, 0.5]);
  });
  it('takes complete stock when the extra time is less than the shortage cost', async () => {
    const plan = await planVisits([aid, sos('D', 360, 'P2', false)], stock(['C','D'], warehouse(30, 2), warehouse(400)), false, table);
    expect(plan.supplyPlan?.warehouse.id).toBe('W400');
    expect(plan.supplyPlan?.warehouse).not.toHaveProperty('available');
  });
  it('does not create an empty goods-only trip', async () => {
    await expect(planVisits([aid], null, false, table)).rejects.toThrow('SUPPLY_NO_STOCK');
  });
  it('keeps external teams independent of inventory', async () => {
    const plan = await planVisits([mixed, aid], null, true, table);
    expect(plan.supplyPlan).toBeNull();
    expect(plan.stops.some(s => s.deferred_supply)).toBe(false);
  });
  it('uses one road matrix for five mixed SOS and multiple warehouses', async () => {
    const requests = [1,2,3,4,5].map(i => sos(String(i), 50 * i, 'P2'));
    const roads = jest.fn(table);
    const plan = await planVisits(requests, stock(requests.map(r => r.id), warehouse(-40), warehouse(25)), false, roads);
    expect(roads).toHaveBeenCalledTimes(1);
    expect(plan.stops.map(p => p.id)).toEqual(['W25','1','2','3','4','5']);
    expect(plan.supplyPlan?.targets).toHaveLength(5);
  });
});
