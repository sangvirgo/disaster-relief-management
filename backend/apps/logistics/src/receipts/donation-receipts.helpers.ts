import { AppError } from '@c48/technical/errors/errors';
import { quantityUnits, validateQuantity } from '../common/quantity';
import { ReceiptCountLineDto } from './donation-receipts.dto';

export interface ReceiptLineFacts {
  item_id: string;
  counted_quantity: string;
  accepted_quantity: string;
  held_quantity: string;
  rejected_quantity: string;
  declared_quantity: string | null;
  expiry_date: Date | string | null;
  unit_scale: number | string;
  has_count_line: boolean;
}

export function assertUniqueCountItems(lines: readonly ReceiptCountLineDto[]): string[] {
  const itemIds = lines.map((line) => line.item_id);
  if (new Set(itemIds).size !== itemIds.length) throw new AppError('VALIDATION_FAILED', { status: 400 });
  return itemIds;
}

export function validateCountSplit(line: ReceiptCountLineDto, scale: number): void {
  const counted = quantityUnits(validateQuantity(line.counted_quantity, scale, { allowZero: true }), scale);
  const accepted = quantityUnits(validateQuantity(line.accepted_quantity, scale, { allowZero: true }), scale);
  const held = quantityUnits(validateQuantity(line.held_quantity, scale, { allowZero: true }), scale);
  const rejected = quantityUnits(validateQuantity(line.rejected_quantity, scale, { allowZero: true }), scale);
  if (counted !== accepted + held + rejected) throw new AppError('COUNT_SPLIT_MISMATCH', { status: 400 });
  if ((held > 0n || rejected > 0n) && !line.condition_note?.trim()) {
    throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Vui lòng ghi rõ tình trạng hàng bị giữ lại hoặc từ chối.' });
  }
  if (accepted > 0n && line.expiry_date && String(line.expiry_date).slice(0, 10) < new Date().toISOString().slice(0, 10)) {
    throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Hàng đã hết hạn không thể được chấp nhận vào kho.' });
  }
}

export function assertHeldReleaseConserved(
  previous: readonly ReceiptLineFacts[],
  current: readonly ReceiptLineFacts[],
): void {
  const byItem = (lines: readonly ReceiptLineFacts[]) => new Map(lines.map((line) => [line.item_id, line]));
  const before = byItem(previous);
  const after = byItem(current);
  const itemIds = new Set([...before.keys(), ...after.keys()]);
  let released = 0n;

  for (const itemId of itemIds) {
    const oldLine = before.get(itemId);
    const newLine = after.get(itemId);
    const scale = Number(newLine?.unit_scale ?? oldLine?.unit_scale ?? 0);
    const oldCounted = units(oldLine?.counted_quantity ?? '0', scale);
    const newCounted = units(newLine?.counted_quantity ?? '0', scale);
    const oldAccepted = units(oldLine?.accepted_quantity ?? '0', scale);
    const newAccepted = units(newLine?.accepted_quantity ?? '0', scale);
    const oldHeld = units(oldLine?.held_quantity ?? '0', scale);
    const newHeld = units(newLine?.held_quantity ?? '0', scale);
    const oldRejected = units(oldLine?.rejected_quantity ?? '0', scale);
    const newRejected = units(newLine?.rejected_quantity ?? '0', scale);
    const acceptedDelta = newAccepted - oldAccepted;
    const heldDelta = oldHeld - newHeld;

    if (newCounted !== oldCounted || newRejected !== oldRejected || acceptedDelta < 0n || heldDelta < 0n || acceptedDelta !== heldDelta) {
      throw new AppError('VALIDATION_FAILED', { status: 400 });
    }
    released += acceptedDelta;
  }
  if (released <= 0n) throw new AppError('VALIDATION_FAILED', { status: 400 });
}

export function receiptLineFlags(line: ReceiptLineFacts, now = new Date(), expiringSoonDays = 30): string[] {
  const flags: string[] = [];
  const scale = Number(line.unit_scale);
  const values = [line.counted_quantity, line.accepted_quantity, line.held_quantity, line.rejected_quantity];
  const unitError = !Number.isInteger(scale) || scale < 0 || scale > 3 || values.some((value) => fractionDigits(value) > scale) ||
    (line.declared_quantity !== null && fractionDigits(line.declared_quantity) > scale);

  if (line.has_count_line && line.declared_quantity === null) flags.push('UNEXPECTED_ITEM');
  if ((line.has_count_line || line.declared_quantity !== null) && unitError) flags.push('UNIT_OR_SCALE_ERROR');
  if (line.declared_quantity !== null && !unitError) {
    const counted = units(line.counted_quantity, scale);
    const declared = units(line.declared_quantity, scale);
    flags.push(counted === declared ? 'MATCH' : counted < declared ? 'SHORT' : 'OVER');
  }
  if (line.has_count_line) {
    if (line.expiry_date && new Date(line.expiry_date).getTime() <= now.getTime() + expiringSoonDays * 86_400_000) {
      flags.push('EXPIRING_SOON');
    }
  }
  return flags;
}

function units(value: string, scale: number): bigint {
  return receiptQuantityUnits(value, scale);
}

export function receiptQuantityUnits(value: string, scale: number): bigint {
  return quantityUnits(validateQuantity(normalizeQuantity(value), scale, { allowZero: true }), scale);
}

function fractionDigits(value: string): number {
  return normalizeQuantity(value).split('.')[1]?.length ?? 0;
}

function normalizeQuantity(value: string): string {
  const match = /^(-?(?:0|[1-9][0-9]*))(?:\.([0-9]+))?$/u.exec(value);
  if (!match || match[2] === undefined) return value;
  const fraction = match[2].replace(/0+$/u, '');
  return fraction ? `${match[1]}.${fraction}` : match[1]!;
}

/** A donation can carry at most this many disputes. */
export const MAX_DISPUTES_PER_DONATION = 2;

/**
 * SQL predicate: the user (a bind placeholder) took part in this delivery's receipt: counted it, reviewed or confirmed it,
 * posted stock for it, opened a dispute on it or is the donor. Such a user must neither see nor resolve its disputes.
 */
export function involvedInDeliverySql(deliveryIdSql: string, userParam: string): string {
  return `(EXISTS (SELECT 1 FROM receipt_count rc JOIN donation_receipt rr ON rr.id=rc.receipt_id
                    WHERE rr.delivery_id=${deliveryIdSql} AND rc.counted_by_user_id=${userParam})
        OR EXISTS (SELECT 1 FROM receipt_review rv WHERE rv.delivery_id=${deliveryIdSql} AND rv.reviewer_user_id=${userParam})
        OR EXISTS (SELECT 1 FROM stock_movement sm JOIN donation_receipt rr ON rr.id=sm.receipt_id
                    WHERE rr.delivery_id=${deliveryIdSql} AND sm.actor_user_id=${userParam})
        OR EXISTS (SELECT 1 FROM donation_dispute od WHERE od.delivery_id=${deliveryIdSql} AND od.opened_by_user_id=${userParam})
        OR EXISTS (SELECT 1 FROM donation_delivery od2 WHERE od2.id=${deliveryIdSql} AND od2.donor_user_id=${userParam}))`;
}
