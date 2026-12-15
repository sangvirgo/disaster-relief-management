import { assertSingleNeedGroup, assertSingleP1, routePriorities } from '../src/missions/route-priority';
import { dispatchReference } from '../src/operations/request-operations.team-candidates.helpers';

const original = { id: 'a', priority: 'P1', needs_relief_supplies: true, delivery_only: true };
const rescue = { id: 'b', priority: 'P1', needs_relief_supplies: true, delivery_only: false };

describe('one effective P1 per new dispatch', () => {
  it('allows one P1 and four ordinary reports plus a pickup', () => {
    expect(() => assertSingleP1([rescue, ...Array(4).fill({ priority: 'P2' }), { kind: 'WAREHOUSE' }])).not.toThrow();
    expect(() => assertSingleP1([{ priority: 'P4' }])).not.toThrow();
  });
  it('keeps the original SOS intact when a delivery is downgraded', () => {
    const stops = routePriorities([rescue, original], original.id, 'P3');
    expect(stops.map(s => s.priority)).toEqual(['P1', 'P3']);
    expect(original.priority).toBe('P1');
    expect(() => assertSingleP1(stops)).not.toThrow();
    expect(dispatchReference(stops[1]!, stops).id).toBe(rescue.id);
  });
  it('rejects an upgrade to a second P1 for delivery', () => {
    const stops = routePriorities([{ ...original, priority: 'P3' }, rescue], original.id, 'P1');
    expect(() => assertSingleP1(stops)).toThrow('ROUTE_GROUP_P1_LIMIT');
  });
  it('counts the original priority if no override was chosen', () => {
    expect(() => assertSingleP1(routePriorities([original, rescue], original.id))).toThrow('ROUTE_GROUP_P1_LIMIT');
  });
  it('does not allow an override for ordinary rescue or another group member', () => {
    const stops = routePriorities([rescue, original], rescue.id, 'P4');
    expect(stops.map(s => s.priority)).toEqual(['P1', 'P1']);
    expect(() => assertSingleP1(stops)).toThrow('ROUTE_GROUP_P1_LIMIT');
  });
  it('counts goods-only P1 and preserves the priority of flagged P2 rescues', () => {
    const danger = { priority: 'P2', reporter_declared_danger: true };
    expect(() => assertSingleP1([danger, rescue])).not.toThrow();
    const delivery = { ...original, needs_rescue: false };
    expect(() => assertSingleP1([delivery, rescue])).toThrow('ROUTE_GROUP_P1_LIMIT');
  });
});

describe('rescue and relief are routed separately', () => {
  it('accepts a group with one need and rejects a mixed group', () => {
    expect(() => assertSingleNeedGroup([{ needs_rescue: true, needs_relief_supplies: false }, { needs_rescue: true, needs_relief_supplies: false }])).not.toThrow();
    expect(() => assertSingleNeedGroup([{ needs_rescue: false, needs_relief_supplies: true }, { needs_rescue: false, needs_relief_supplies: true }])).not.toThrow();
    expect(() => assertSingleNeedGroup([{ needs_rescue: true, needs_relief_supplies: false }, { needs_rescue: false, needs_relief_supplies: true }]))
      .toThrow('ROUTE_NEEDS_MIXED');
  });
});
