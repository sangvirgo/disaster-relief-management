import { Grant, validGrant } from '@c48/identity-contracts/permissions';
import { driveScopeSql } from '../src/drives/drives.helpers';
import { hasWarehouseScope, stockWarehouseScopeSql } from '../src/stock/stock.scope';

const local = '00000000-0000-4000-8000-0000000a2e06';
const staff: Grant = { role_code: 'WAREHOUSE_STAFF', scope_type: 'WAREHOUSE', warehouse_id: local };
const citizen: Grant = { role_code: 'CITIZEN', scope_type: 'SYSTEM' };

describe('assigned warehouse scope', () => {
  it('requires an explicit warehouse reference and matching role', () => {
    expect(validGrant(staff)).toBe(true);
    expect(validGrant({ ...staff, warehouse_id: null })).toBe(false);
    expect(validGrant({ ...staff, scope_type: 'SYSTEM' })).toBe(false);
    expect(validGrant({ ...citizen, warehouse_id: local })).toBe(false);
  });

  it('keeps stock and drive lists local even with citizen access', () => {
    const args: unknown[] = ['filter'];
    const grants = [citizen, staff];
    expect(stockWarehouseScopeSql(grants, args)).toBe('w.id=$2');
    expect(driveScopeSql(grants, args, ['DONATION_DRIVE_MANAGE'])).toBe('d.intake_warehouse_id=$3');
    expect(args).toEqual(['filter', local, local]);
    expect(hasWarehouseScope(grants, { warehouse_id: local })).toBe(true);
    expect(hasWarehouseScope(grants, { warehouse_id: 'other' })).toBe(false);
    expect(() => stockWarehouseScopeSql([citizen], [])).toThrow();
    expect(() => driveScopeSql(grants, [], ['DONATION_INTAKE', 'DONATION_REVIEW'])).toThrow();
  });
});
