import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decimalFromUnits, quantityUnits } from '../common/quantity';

export async function reserveSupply(
  db: EntityManager,
  input: { balanceId: string; needId: string; itemId: string; warehouseId: string; quantity: string; actorId: string;
    existing?: string; operation?: string },
): Promise<string> {
  let id = input.existing;
  if (id) {
    // Quantity is the cumulative reservation. Issued, released and settled counters keep their prior values.
    await db.query('UPDATE commitment SET quantity=quantity+$2::numeric,version=version+1 WHERE id=$1', [id, input.quantity]);
  } else {
    const [row] = await db.query(
      `INSERT INTO commitment (relief_need_id,item_id,warehouse_id,quantity,created_by_user_id)
       VALUES ($1,$2,$3,$4::numeric,$5) RETURNING id`,
      [input.needId, input.itemId, input.warehouseId, input.quantity, input.actorId],
    ) as Array<{ id: string }>;
    id = row?.id;
  }
  if (!id) throw new AppError('INTERNAL_ERROR', { status: 500 });
  await db.query(
    `INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,commitment_id,operation_ref,actor_user_id)
     VALUES ($1,'RESERVE',0,$2::numeric,$3,$4,$5)`,
    [input.balanceId, input.quantity, id, input.operation ?? `COMMITMENT_RESERVE:${id}`, input.actorId],
  );
  return id;
}

/** Lock requests before crediting balances, in the same order in which they will be topped up. */
export async function lockTopUpRequests(db: EntityManager, warehouseId: string, itemIds: string[]) {
  const requests = await db.query(`
    SELECT s.id,s.version FROM supply_request s
     WHERE s.warehouse_id=$1 AND s.status='READY' AND s.expires_at>clock_timestamp()
       AND EXISTS (SELECT 1 FROM supply_request_line l WHERE l.supply_request_id=s.id
                   AND l.item_id=ANY($2::uuid[]) AND l.requested_quantity>l.reserved_quantity)
     ORDER BY s.created_at,s.id FOR UPDATE OF s
  `, [warehouseId, itemIds]) as Array<{ id: string; version: number }>;
  if (requests.length) {
    await db.query(`
      SELECT c.id FROM fulfillment_cycle c WHERE EXISTS (
        SELECT 1 FROM supply_request_line l JOIN relief_need n ON n.id=l.relief_need_id
        WHERE n.cycle_id=c.id AND l.supply_request_id=ANY($1::uuid[]) AND l.item_id=ANY($2::uuid[])
      ) ORDER BY c.request_id,c.work_cycle FOR UPDATE OF c
    `, [requests.map(row => row.id), itemIds]);
  }
  return requests;
}

interface Arrival { item_id: string; quantity: string; unit_scale: number }

export async function topUpSupplyRequests(
  db: EntityManager, warehouseId: string, arrivals: Arrival[], actorId: string,
  requests: Awaited<ReturnType<typeof lockTopUpRequests>>,
) {
  const remaining = new Map(arrivals.map(line => [line.item_id, quantityUnits(line.quantity, line.unit_scale)]));
  for (const request of requests) {
    const itemIds = [...remaining].filter(([, quantity]) => quantity > 0n).map(([id]) => id);
    if (!itemIds.length) break;
    const lines = await db.query(`
      SELECT l.item_id,l.relief_need_id,l.commitment_id,b.id AS balance_id,u.scale,
             (l.requested_quantity-l.reserved_quantity)::text AS shortage,
             l.reserved_quantity::text
        FROM supply_request_line l JOIN supply_request s ON s.id=l.supply_request_id
        JOIN relief_need n ON n.id=l.relief_need_id JOIN fulfillment_cycle c ON c.id=n.cycle_id
        JOIN stock_balance b ON b.warehouse_id=s.warehouse_id AND b.item_id=l.item_id
        JOIN item i ON i.id=l.item_id JOIN unit u ON u.code=i.unit_code
       WHERE s.id=$1 AND s.expires_at>clock_timestamp() AND l.item_id=ANY($2::uuid[]) AND c.state='OPEN'
         AND n.status IN ('OPEN','PARTIALLY_FULFILLED') AND l.requested_quantity>l.reserved_quantity
       ORDER BY l.item_id,l.relief_need_id
    `, [request.id, itemIds]) as Array<{
      item_id: string; relief_need_id: string; commitment_id: string | null; balance_id: string;
      scale: number; shortage: string; reserved_quantity: string;
    }>;
    const changes = [];
    for (const line of lines) {
      // Read free stock again when more than one target of a grouped request uses the same balance.
      const [balance] = await db.query('SELECT (on_hand-reserved)::text AS free FROM stock_balance WHERE id=$1',
        [line.balance_id]) as Array<{ free: string }>;
      const left = remaining.get(line.item_id) ?? 0n;
      const shortage = quantityUnits(line.shortage, line.scale);
      const free = quantityUnits(balance!.free, line.scale);
      const amount = [left, shortage, free].reduce((min, next) => next < min ? next : min);
      if (amount <= 0n) continue;
      const quantity = decimalFromUnits(amount, line.scale);
      const commitmentId = await reserveSupply(db, {
        balanceId: line.balance_id, needId: line.relief_need_id, itemId: line.item_id, warehouseId, quantity, actorId,
        ...(line.commitment_id ? { existing: line.commitment_id } : {}),
        operation: `SUPPLY_TOP_UP:${request.id}:${line.relief_need_id}:${request.version + 1}`,
      });
      await db.query('UPDATE supply_request_line SET reserved_quantity=reserved_quantity+$3::numeric,commitment_id=$4 WHERE supply_request_id=$1 AND relief_need_id=$2',
        [request.id, line.relief_need_id, quantity, commitmentId]);
      remaining.set(line.item_id, left - amount);
      changes.push({ relief_need_id: line.relief_need_id, item_id: line.item_id, before: line.reserved_quantity, added: quantity,
        after: decimalFromUnits(quantityUnits(line.reserved_quantity, line.scale) + amount, line.scale) });
    }
    if (!changes.length) continue;
    await db.query('UPDATE supply_request SET version=version+1,updated_at=clock_timestamp() WHERE id=$1', [request.id]);
    await db.query(`INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state)
      VALUES ($1,'SUPPLY_REQUEST_TOPPED_UP','supply_request',$2,$3::jsonb,$4::jsonb)`,
    [actorId, request.id, JSON.stringify({ version: request.version }), JSON.stringify({ version: request.version + 1, lines: changes })]);
  }
}
