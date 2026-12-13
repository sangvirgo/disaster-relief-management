import type { DataSource } from 'typeorm';
import { assertHeldReleaseConserved, type ReceiptLineFacts } from './donation-receipts.helpers';
import { AppError } from '@c48/technical/errors/errors';

type Reader = Pick<DataSource, 'query'>;

// Both receipt details and donor lists include posted dispute adjustments.
export function recountAdjustmentIds(receiptId: '$1' | 'r.id'): string {
  return `SELECT a.id FROM donation_receipt receipt JOIN donation_dispute d ON d.delivery_id=receipt.delivery_id
          JOIN stock_adjustment a ON a.reason='Đếm lại theo khiếu nại ' || d.id::text
          WHERE receipt.id=${receiptId}`;
}

/** Return only quantities and catalog labels. Never expose audit payloads, names or notes. */
export async function readRecount(query: Reader, receiptId: string) {
  return query.query(
    `WITH latest AS (
       SELECT a.after_state->'recount_lines' AS lines
         FROM donation_receipt r JOIN donation_dispute d ON d.delivery_id=r.delivery_id
         JOIN audit_log a ON a.entity_type='donation_dispute' AND a.entity_id=d.id::text
          AND a.action='DONATION_DISPUTE_RECOUNTED'
        WHERE r.id=$1 AND d.status='RESOLVED' AND d.recount_matched IS NOT NULL
        ORDER BY d.resolved_at DESC,d.id DESC LIMIT 1
     ), final_lines AS (
       SELECT line.* FROM latest l CROSS JOIN LATERAL jsonb_to_recordset(l.lines)
         AS line(item_id uuid, counted_quantity numeric, accepted_quantity numeric)
     ), ledger AS (
       SELECT b.item_id, sum(m.delta_on_hand) AS net,
              sum(CASE WHEN m.receipt_id=$1 THEN m.delta_on_hand ELSE 0 END) AS original
         FROM stock_movement m JOIN stock_balance b ON b.id=m.balance_id
        WHERE m.receipt_id=$1 OR m.adjustment_id IN (
          ${recountAdjustmentIds('$1')})
        GROUP BY b.item_id
     )
     SELECT i.id AS item_id,i.name AS item_name,u.display_name AS unit_name,
            coalesce(f.counted_quantity,0)::text AS counted_quantity,
            coalesce(f.accepted_quantity,0)::text AS accepted_quantity,
            coalesce(b.original,0)::text AS original_quantity,
            coalesce(b.net,0)::text AS booked_quantity
       FROM final_lines f FULL JOIN ledger b USING (item_id)
       JOIN item i ON i.id=coalesce(f.item_id,b.item_id) JOIN unit u ON u.code=i.unit_code
      WHERE EXISTS (SELECT 1 FROM latest)
      ORDER BY i.name,i.id`, [receiptId],
  ) as Promise<Array<{ item_id: string; item_name: string; unit_name: string; counted_quantity: string;
    accepted_quantity: string; original_quantity: string; booked_quantity: string }>>;
}

/** Mirror the command's conservation and already-posted checks without modifying the ledger. */
export async function hasPendingRelease(query: Reader, receiptId: string, revision: number) {
  const rows = await query.query(
    `SELECT l.*, u.scale AS unit_scale,
            (SELECT coalesce(sum(m.delta_on_hand),0) FROM stock_movement m
               JOIN stock_balance b ON b.id=m.balance_id
              WHERE m.receipt_id=l.receipt_id AND b.item_id=l.item_id
                AND m.movement_type IN ('RECEIPT','RECEIPT_HELD_RELEASE')) AS posted
       FROM receipt_count_line l JOIN item i ON i.id=l.item_id JOIN unit u ON u.code=i.unit_code
      WHERE l.receipt_id=$1 AND l.revision IN ($2::integer-1,$2::integer)`,
    [receiptId, revision],
  ) as (ReceiptLineFacts & { revision: number; posted: string })[];
  const current = rows.filter(l => Number(l.revision) === revision);
  try {
    assertHeldReleaseConserved(rows.filter(l => Number(l.revision) === revision - 1), current);
  } catch (error) {
    if (error instanceof AppError && error.code === 'VALIDATION_FAILED') return false;
    throw error;
  }
  return current.every(l => Number(l.accepted_quantity) >= Number(l.posted)) &&
    current.some(l => Number(l.accepted_quantity) > Number(l.posted));
}
