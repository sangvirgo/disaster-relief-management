import type { DonationReceiptLine } from '../../types/api';
import type { EditableCountLine } from './components/ReceiptCountEditor';

export function buildDisputeRecountLines(receiptLines: readonly DonationReceiptLine[]): EditableCountLine[] {
  return receiptLines.map(line => ({
    item_id: line.item_id,
    item_name: line.item_name,
    unit_name: line.unit_name,
    unit_scale: line.unit_scale,
    declared_quantity: null,
    counted_quantity: '',
    accepted_quantity: '',
    held_quantity: '0',
    rejected_quantity: '0',
    condition_note: '',
    expiry_date: '',
  }));
}
