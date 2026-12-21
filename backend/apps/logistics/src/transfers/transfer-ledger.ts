import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { trimTrailingFractionZeros } from '../common/quantity';
import type { Line, Transfer, TransferEvent } from './transfer-rules';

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
  if (!ids.length) return new Map<string, Line[]>();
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

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export interface TransferTimeline {
  dispatched_at: string | null;
  received_at: string | null;
  events: TransferEvent[];
}

export async function readEvents(
  db: EntityManager,
  transfers: Pick<Transfer, 'id' | 'created_at'>[],
): Promise<Map<string, TransferTimeline>> {
  const result = new Map<string, TransferTimeline>();
  if (!transfers.length) return result;
  const ids = transfers.map((t) => t.id);
  const [auditRows, movementRows] = await Promise.all([
    db.query(
      `SELECT entity_id AS transfer_id, action, after_state->>'status' AS status, reason, created_at
       FROM audit_log
       WHERE entity_type='stock_transfer' AND entity_id=ANY($1::text[])
       ORDER BY created_at ASC, id ASC`,
      [ids],
    ) as Promise<{ transfer_id: string; action: string; status: string | null; reason: string | null; created_at: Date | string }[]>,
    db.query(
      `SELECT l.transfer_id, m.movement_type, MIN(m.created_at) AS created_at
       FROM stock_movement m
       JOIN stock_transfer_line l ON l.id=m.transfer_line_id
       WHERE l.transfer_id=ANY($1::uuid[]) AND m.movement_type IN ('TRANSFER_OUT','TRANSFER_IN')
       GROUP BY l.transfer_id, m.movement_type`,
      [ids],
    ) as Promise<{ transfer_id: string; movement_type: 'TRANSFER_OUT' | 'TRANSFER_IN'; created_at: Date | string }[]>,
  ]);

  const byTransfer = new Map<string, TransferEvent[]>();
  for (const row of auditRows) {
    const createdAt = toIso(row.created_at);
    if (!createdAt) continue;
    const list = byTransfer.get(row.transfer_id) ?? [];
    list.push({
      action: row.action,
      status: row.status ?? null,
      reason: row.reason ?? null,
      created_at: createdAt,
    });
    byTransfer.set(row.transfer_id, list);
  }

  const movements = new Map<string, { out?: string | null; in?: string | null }>();
  for (const row of movementRows) {
    const entry = movements.get(row.transfer_id) ?? {};
    const at = toIso(row.created_at);
    if (row.movement_type === 'TRANSFER_OUT') entry.out = at;
    else if (row.movement_type === 'TRANSFER_IN') entry.in = at;
    movements.set(row.transfer_id, entry);
  }

  for (const t of transfers) {
    const events = [...(byTransfer.get(t.id) ?? [])];
    const createdAt = toIso(t.created_at);
    if (createdAt && !events.some((e) => e.action === 'TRANSFER_CREATE')) {
      events.unshift({
        action: 'TRANSFER_CREATE',
        status: 'REQUESTED',
        reason: null,
        created_at: createdAt,
      });
    }
    const move = movements.get(t.id);
    const dispatchEvent = [...events].reverse().find((e) => e.action === 'TRANSFER_DISPATCH');
    const receiveEvent = [...events].reverse().find((e) => e.action === 'TRANSFER_RECEIVE');
    const dispatched_at = dispatchEvent?.created_at ?? move?.out ?? null;
    const received_at = receiveEvent?.created_at ?? move?.in ?? null;

    if (dispatched_at && !dispatchEvent) {
      events.push({ action: 'TRANSFER_DISPATCH', status: 'IN_TRANSIT', reason: null, created_at: dispatched_at });
    }
    if (received_at && !receiveEvent) {
      events.push({ action: 'TRANSFER_RECEIVE', status: 'RECEIVED', reason: null, created_at: received_at });
    }
    events.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

    result.set(t.id, { dispatched_at, received_at, events });
  }
  return result;
}
