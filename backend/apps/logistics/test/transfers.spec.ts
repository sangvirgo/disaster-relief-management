import { describe, it, expect } from '@jest/globals';
import { actions, actorScope, count, reconcile, type Line, type Transfer } from '../src/transfers/transfer-rules';

const destination = actorScope(
  { userId: 'dest', grants: [{ role_code: 'WAREHOUSE_STAFF', scope_type: 'WAREHOUSE', warehouse_id: 'B' }] },
  [],
);
const source = actorScope({ userId: 'src', grants: [{ role_code: 'WAREHOUSE_STAFF', scope_type: 'WAREHOUSE', warehouse_id: 'A' }] }, []);
const team = actorScope({ userId: 'lead', grants: [] }, ['T']);
const manager = actorScope({ userId: 'mgr', grants: [{ role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' }] }, []);
const row = (status: string) => ({ status, team_id: 'T', destination_warehouse_id: 'B', source_warehouse_id: 'A' }) as Transfer;

describe('Transfer boundaries', () => {
  it('separates warehouse, carrier and manager responsibilities', () => {
    expect(actions(row('REQUESTED'), manager)).toContain('source');
    expect(actions(row('SELECTED'), destination)).toEqual([]);
    expect(actions(row('SELECTED'), source)).toContain('issue');
    expect(actions(row('ACCEPTED'), source)).toEqual([]);
    expect(actions(row('ACCEPTED'), team)).toContain('pickup');
    expect(actions(row('PICKED_UP'), source)).toEqual(['dispatch']);
    expect(actions(row('PICKED_UP'), manager)).not.toContain('dispatch');
    expect(actions(row('IN_TRANSIT'), manager)).not.toContain('cancel');
    expect(actions(row('IN_TRANSIT'), destination)).toEqual([]);
    expect(actions(row('IN_TRANSIT'), team)).toEqual(['arrive']);
    expect(actions(row('ARRIVED'), destination)).toEqual(['receive']);
    expect(actions(row('RECEIVED'), destination)).toEqual([]);
    expect(actions(row('DISCREPANCY'), manager)).toEqual(['resolve']);
  });
  it('external carriers skip internal application steps only', () => {
    expect(actions({ ...row('ACCEPTED'), team_id: null }, source)).toEqual(['dispatch']);
    expect(actions({ ...row('IN_TRANSIT'), team_id: null }, destination)).toEqual(['receive']);
  });
  it('enforces item scale and maximum', () => {
    for (const n of ['-2', '0', '10000', '1.1']) expect(() => count(n, 0)).toThrow();
    expect(count('9999', 0)).toBe(9999n);
    expect(() => count('9999.001', 3)).toThrow();
  });
  it('reconciles shortages, damage, excess and decimal quantities exactly', () => {
    const l = { issued_quantity: '500', unit_scale: 0 } as Line;
    expect(reconcile(l, '490', '5').lost_quantity).toBe('5');
    expect(reconcile(l, '0', '500').lost_quantity).toBe('0');
    expect(() => reconcile(l, '500', '1')).toThrow();
    expect(reconcile({ ...l, issued_quantity: '0.3', unit_scale: 3 }, '0.1', '0.2').lost_quantity).toBe('0.000');
  });
});
