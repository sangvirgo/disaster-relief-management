import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { trimTrailingFractionZeros } from '../common/quantity';
import type { Line, Transfer } from './transfer-rules';

export async function writeMovement(
  db: EntityManager,
  t: Transfer,
  l: Line,
  actor: string,
  movement: 'RESERVE' | 'RELEASE' | 'TRANSFER_OUT' | 'TRANSFER_IN',
) {
  const incoming = movement === 'TRANSFER_IN';
  const warehouse = incoming ? t.destination_warehouse_id : t.source_warehouse_id;
  const quantity = incoming ? l.received_quantity! : l.issued_quantity!;
  if (Number(quantity) === 0) return;
  if (incoming)
    await db.query(
      `INSERT INTO stock_balance(warehouse_id,item_id) VALUES($1,$2)
    ON CONFLICT(warehouse_id,item_id) DO NOTHING`,
      [warehouse, l.item_id],
    );
  // The privileged ledger trigger locks and checks balances. Never update stock_balance here.
  const rows = await db.query(
    `INSERT INTO stock_movement
      (balance_id,movement_type,delta_on_hand,delta_reserved,transfer_line_id,operation_ref,actor_user_id)
      SELECT id,$3,
        CASE $3 WHEN 'TRANSFER_OUT' THEN -$4::numeric WHEN 'TRANSFER_IN' THEN $4::numeric ELSE 0 END,
        CASE $3 WHEN 'RESERVE' THEN $4::numeric WHEN 'TRANSFER_IN' THEN 0 ELSE -$4::numeric END,
        $5,$6,$7 FROM stock_balance WHERE warehouse_id=$1 AND item_id=$2
        AND ($3 <> 'RESERVE' OR on_hand-reserved >= $4::numeric) RETURNING id`,
    [warehouse, l.item_id, movement, quantity, l.id, 'TRANSFER:' + movement + ':' + l.id, actor],
  );
  if (!rows.length) throw new AppError('INSUFFICIENT_STOCK', { status: 409 });
}

export async function readLines(db: EntityManager, ids: string[]) {
  const lines = (await db.query(
    `SELECT l.*,i.name AS item_name,i.unit_code,u.display_name AS unit_name,u.scale AS unit_scale
    FROM stock_transfer_line l JOIN item i ON i.id=l.item_id JOIN unit u ON i.unit_code=u.code
    WHERE l.transfer_id=ANY($1::uuid[]) ORDER BY l.item_id`,
    [ids],
  )) as (Line & { transfer_id: string })[];
  const byTransfer = new Map<string, Line[]>();
  for (const l of lines) {
    l.unit_scale = Number(l.unit_scale);
    for (const key of ['quantity', 'team_quantity', 'issued_quantity', 'received_quantity', 'damaged_quantity', 'lost_quantity'] as const) {
      if (l[key] != null) l[key] = trimTrailingFractionZeros(l[key]);
    }
    if (!byTransfer.has(l.transfer_id)) byTransfer.set(l.transfer_id, []);
    byTransfer.get(l.transfer_id)!.push(l);
  }
  return byTransfer;
}
