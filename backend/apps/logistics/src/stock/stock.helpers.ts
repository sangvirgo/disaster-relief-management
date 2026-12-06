import { AppError } from '@c48/technical/errors/errors';

export { quantityUnits, validateQuantity } from '../common/quantity';

export const STOCK_ADJUSTMENT_ERROR_MAPPINGS = {
  check: {
    stock_balance_check: 'STOCK_INSUFFICIENT',
    stock_balance_on_hand_check: 'STOCK_INSUFFICIENT',
    stock_balance_reserved_check: 'STOCK_INSUFFICIENT',
    stock_balance_reserved_check1: 'STOCK_INSUFFICIENT',
  },
} as const;

export function assertIndependentAdjustmentReviewer(requesterId: string, reviewerId: string): void {
  if (requesterId === reviewerId) throw new AppError('FORBIDDEN', { status: 403 });
}
