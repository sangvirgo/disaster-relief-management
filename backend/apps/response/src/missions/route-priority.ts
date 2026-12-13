import { AppError } from '@c48/technical/errors/errors';

type StopPriority = { id: string; priority?: string | null; delivery_only?: boolean; needs_relief_supplies?: boolean };

/** Only the current cycle's verified delivery-only anchor can override the original SOS priority. */
export function routePriorities<T extends StopPriority>(rows: T[], anchorId: string, deliveryPriority?: string): T[] {
  return rows.map(row => row.id === anchorId && row.delivery_only && row.needs_relief_supplies && deliveryPriority
    ? { ...row, priority: deliveryPriority } : row);
}

export function assertSingleP1(stops: readonly { priority?: string | null; kind?: string }[]) {
  if (stops.filter(s => s.kind !== 'WAREHOUSE' && s.priority === 'P1').length > 1) {
    throw new AppError('ROUTE_GROUP_P1_LIMIT', { status: 409,
      userMessage: 'Mỗi tuyến chỉ được có một SOS mức P1. Hãy bỏ bớt một điểm P1 hoặc giao tuyến riêng.' });
  }
}
