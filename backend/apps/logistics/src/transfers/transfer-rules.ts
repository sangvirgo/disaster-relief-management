import type { LogisticsSession } from '../auth/logistics-identity.service';
import { AppError } from '@c48/technical/errors/errors';
import { decimalFromUnits, quantityUnits, validateQuantity } from '../common/quantity';
import type { Team } from './transfer-routing.service';

export interface Line {
  id: string;
  item_id: string;
  unit_scale: number;
  quantity: string;
  issued_quantity: string | null;
  team_quantity: string | null;
  received_quantity: string | null;
  damaged_quantity: string | null;
  lost_quantity: string | null;
}
export interface TransferEvent {
  action: string;
  status: string | null;
  reason: string | null;
  created_at: string;
}
export interface Transfer {
  id: string;
  code: string;
  group_code: string;
  split_count: number;
  supply_gap_id?: string | null;
  version: number;
  status: string;
  source_warehouse_id: string | null;
  destination_warehouse_id: string;
  team_id: string | null;
  team: Team | null;
  carrier_name: string | null;
  contact: string | null;
  reference: string | null;
  reason: string | null;
  created_at?: Date | string;
  updated_at?: Date | string;
  dispatched_at?: string | null;
  received_at?: string | null;
  events?: TransferEvent[];
  lines: Line[];
  issued_by: string | null;
  dispatched_by: string | null;
  received_by: string | null;
}
export function actorScope(session: LogisticsSession, teams: string[]) {
  const grants = session.grants;
  return {
    user: session.userId,
    teams,
    manager: grants.some((g) => g.role_code === 'OPERATIONS_MANAGER' && g.scope_type === 'SYSTEM'),
    coordinator: grants.some((g) => g.role_code === 'COORDINATOR' && g.scope_type === 'SYSTEM'),
    warehouses: grants.flatMap((g) =>
      g.role_code === 'WAREHOUSE_STAFF' && g.scope_type === 'WAREHOUSE' && g.warehouse_id ? [g.warehouse_id] : [],
    ),
  };
}
export type Scope = ReturnType<typeof actorScope>;

export function actions(t: Transfer, s: Scope): string[] {
  const source = !!t.source_warehouse_id && s.warehouses.includes(t.source_warehouse_id);
  const destination = s.warehouses.includes(t.destination_warehouse_id);
  const leader = !!t.team_id && s.teams.includes(t.team_id);
  const carrier = leader && !source && !destination && t.issued_by !== s.user && t.dispatched_by !== s.user;
  const allowed: string[] = [];
  switch (t.status) {
    case 'REQUESTED':
      if (s.manager) allowed.push('source');
      break;
    case 'SELECTED':
      if (source) allowed.push('issue', 'decline');
      break;
    case 'RESERVED':
      if (s.coordinator) allowed.push('assign');
      break;
    case 'ASSIGNED':
      if (carrier) allowed.push('accept');
      if (leader) allowed.push('reject');
      break;
    case 'ACCEPTED':
      if (carrier) allowed.push('pickup');
      if (leader) allowed.push('reject');
      if (!t.team_id && source) allowed.push('dispatch');
      break;
    case 'PICKED_UP':
      if (source && !leader) allowed.push('dispatch');
      break;
    case 'IN_TRANSIT':
      if (carrier) allowed.push('arrive');
      if (!t.team_id && destination && t.dispatched_by !== s.user) allowed.push('receive');
      break;
    case 'ARRIVED':
      if (destination && !leader && t.dispatched_by !== s.user) allowed.push('receive');
      break;
    case 'DISCREPANCY':
      if (s.manager && t.received_by !== s.user && t.dispatched_by !== s.user) allowed.push('resolve');
      break;
  }
  if (
    ['REQUESTED', 'SELECTED', 'RESERVED', 'ASSIGNED', 'ACCEPTED', 'PICKED_UP'].includes(t.status) &&
    (s.manager || (destination && t.status === 'REQUESTED'))
  )
    allowed.push('cancel');
  return allowed;
}

export function invalid(message: string): never {
  throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: message });
}

export function count(value: string, scale: number, allowZero = false, proposal = false): bigint {
  const n = quantityUnits(validateQuantity(value, scale, { allowZero }), scale);
  if (!proposal && n > 9999n * 10n ** BigInt(scale)) invalid('Số lượng tối đa là 9.999 cho mỗi vật phẩm.');
  return n;
}

export function reconcile(line: Line, received: string, damaged: string, proposal = false) {
  const scale = line.unit_scale;
  const remaining = quantityUnits(line.issued_quantity!, scale) - count(received, scale, true, proposal) - count(damaged, scale, true, proposal);
  if (remaining < 0n) invalid('Tổng số hàng đạt và hư hỏng vượt số lượng xuất kho.');
  return { received_quantity: received, damaged_quantity: damaged, lost_quantity: decimalFromUnits(remaining, scale) };
}
