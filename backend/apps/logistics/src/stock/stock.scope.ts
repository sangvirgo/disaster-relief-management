import { hasPermission, Grant, Permission } from '@c48/identity-contracts/permissions';
import { AppError } from '@c48/technical/errors/errors';

/** The assignment travels in Identity introspection. A CITIZEN grant must never widen it. */
export function localWarehouse(grants: readonly Grant[]): string | undefined {
  if (grants.some(g => g.role_code === 'OPERATIONS_MANAGER' && g.scope_type === 'SYSTEM')) return undefined;
  return grants.find(g => g.role_code === 'WAREHOUSE_STAFF' && g.scope_type === 'WAREHOUSE')?.warehouse_id ?? undefined;
}

export interface WarehouseScope {
  warehouse_id?: string;
  intake_warehouse_id?: string;
  campaign_id?: string | null;
}

export function hasWarehouseScope(grants: readonly Grant[], scope: WarehouseScope = {}): boolean {
  if (!('campaign_id' in scope)) {
    const local = localWarehouse(grants);
    if (local) return local === (scope.warehouse_id ?? scope.intake_warehouse_id);
    return grants.some(g => g.scope_type === 'SYSTEM' && ['OPERATIONS_MANAGER', 'ADMIN', 'COORDINATOR', 'REVIEWER'].includes(g.role_code));
  }
  const campaignId = scope.campaign_id ?? null;
  return grants.some((grant) => grant.scope_type === 'SYSTEM' || (campaignId !== null && grant.campaign_id === campaignId));
}

export function requireWarehousePermission(
  grants: readonly Grant[],
  permission: Permission,
  scope: WarehouseScope = {},
): void {
  if (!hasPermission(grants, permission, { campaignId: scope.campaign_id ?? null, warehouseId: scope.warehouse_id ?? scope.intake_warehouse_id })) {
    throw new AppError('FORBIDDEN', { status: 403 });
  }
}

export function stockWarehouseScopeSql(grants: readonly Grant[], _values: unknown[], _warehouseAlias = 'w'): string {
  const local = localWarehouse(grants);
  if (local) return `${_warehouseAlias}.id=$${_values.push(local)}`;
  if (!hasWarehouseScope(grants)) throw new AppError('FORBIDDEN', { status: 403 });
  return 'TRUE';
}
