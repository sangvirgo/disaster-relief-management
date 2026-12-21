import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { quantityUnits } from '../common/quantity';
import { count, invalid, type Transfer } from './transfer-rules';
import type { TransferCommandDto } from './transfers.dto';

type Candidate = { id: string; eligible: boolean; lines: { item_id: string; available: string }[] };

/** Re-selection splits only the quantities left on this slip, never those of its siblings. */
export function validateAllocation(t: Transfer, d: TransferCommandDto, candidates: Candidate[]) {
  if (d.allocations && d.source_warehouse_id) invalid('Chỉ chọn một cách phân bổ kho.');
  const allocations =
    d.allocations ??
    (d.source_warehouse_id
      ? [
          {
            source_warehouse_id: d.source_warehouse_id,
            lines: t.lines.map(({ item_id, quantity }) => ({ item_id, quantity })),
          },
        ]
      : []);
  if (!allocations.length || allocations.length > 30) invalid('Vui lòng chọn từ 1 đến 30 kho hỗ trợ.');
  const seen = new Set<string>();
  const totals = new Map(t.lines.map((l) => [l.item_id, quantityUnits(l.quantity, l.unit_scale)]));
  for (const a of allocations) {
    const source = a.source_warehouse_id;
    if (source === t.destination_warehouse_id || seen.has(source)) invalid('Kho hỗ trợ bị trùng hoặc trùng với kho nhận.');
    seen.add(source);
    const candidate = candidates.find((c) => c.id === source && c.eligible);
    if (!candidate && candidates.some(c => c.id === source && c.lines.every(line => Number(line.available) === 0)))
      throw new AppError('INSUFFICIENT_STOCK', { status: 409, userMessage: 'Kho đã hết hàng khả dụng. Vui lòng chọn kho khác.' });
    if (!candidate) invalid('Kho hỗ trợ không còn phù hợp. Vui lòng chọn lại.');
    if (!a.lines?.length) invalid('Mỗi kho hỗ trợ cần ít nhất một vật phẩm.');
    const items = new Set<string>();
    for (const line of a.lines) {
      const original = t.lines.find((l) => l.item_id === line.item_id);
      if (!original || items.has(line.item_id)) invalid('Vật phẩm trùng hoặc nằm ngoài phiếu yêu cầu.');
      items.add(line.item_id);
      const n = count(line.quantity, original.unit_scale);
      const available = candidate.lines.find((l) => l.item_id === line.item_id)?.available ?? '0';
      if (n > quantityUnits(available, original.unit_scale)) throw new AppError('INSUFFICIENT_STOCK', { status: 409, userMessage: 'Số lượng phân bổ vượt tồn khả dụng của kho. Vui lòng kiểm tra lại.' });
      totals.set(line.item_id, totals.get(line.item_id)! - n);
    }
  }
  if ([...totals.values()].some((n) => n !== 0n)) invalid('Tổng phân bổ từng vật phẩm phải bằng số lượng yêu cầu.');
  return allocations;
}

export async function selectSources(db: EntityManager, t: Transfer, d: TransferCommandDto, candidates: Candidate[], actor: string) {
  const allocations = validateAllocation(t, d, candidates);
  const warehouseIds = [t.destination_warehouse_id, ...allocations.map((a) => a.source_warehouse_id)];
  const active = await db.query("SELECT id FROM warehouse WHERE id=ANY($1::uuid[]) AND status='ACTIVE' ORDER BY id FOR SHARE", [
    warehouseIds,
  ]);
  if (active.length !== warehouseIds.length) invalid('Kho đã ngừng hoạt động. Vui lòng chọn lại.');
  const requested = allocations.flatMap((a) =>
    a.lines.map(({ item_id, quantity }) => ({ warehouse_id: a.source_warehouse_id, item_id, quantity })),
  );
  const [stock] = await db.query('SELECT public.lock_transfer_stock($1::jsonb) AS available', [JSON.stringify(requested)]);
  if (!stock?.available) throw new AppError('INSUFFICIENT_STOCK', { status: 409, userMessage: 'Tồn kho đã thay đổi. Vui lòng mở lại phiếu để phân bổ.' });
  t.source_warehouse_id = allocations[0]!.source_warehouse_id;
  t.status = 'SELECTED';
  t.reason = null;
  if (allocations.length === 1) return;

  const placed = new Set<string>();
  const siblings: { id: string; code: string; source: string }[] = [];
  for (const [index, allocation] of allocations.entries()) {
    const source = allocation.source_warehouse_id;
    const [target] =
      index === 0
        ? [t]
        : await db.query(
            `INSERT INTO stock_transfer
      (root_code,destination_warehouse_id,source_warehouse_id,status,created_by,note)
      SELECT $2,destination_warehouse_id,$3,'SELECTED',created_by,note FROM stock_transfer WHERE id=$1
      RETURNING id,code`,
            [t.id, t.group_code, source],
          );
    siblings.push({ id: target.id, code: target.code, source });
    for (const line of allocation.lines) {
      // REQUESTED lines have no movements. Move each original line once, then add
      // rows only for further shares of the same item. No delete grant is needed.
      if (!placed.has(line.item_id)) {
        await db.query('UPDATE stock_transfer_line SET transfer_id=$3,quantity=$4 WHERE transfer_id=$1 AND item_id=$2', [
          t.id,
          line.item_id,
          target.id,
          line.quantity,
        ]);
        placed.add(line.item_id);
      } else {
        await db.query('INSERT INTO stock_transfer_line(transfer_id,item_id,quantity) VALUES($1,$2,$3)', [
          target.id,
          line.item_id,
          line.quantity,
        ]);
      }
    }
    if (index > 0)
      await db.query(
        `INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,after_state)
      VALUES($1,'TRANSFER_SOURCE','stock_transfer',$2,$3)`,
        [actor, target.id, { status: 'SELECTED', group_code: t.group_code, parent_id: t.id, source, lines: allocation.lines }],
      );
  }
  await db.query(
    `INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,before_state,after_state)
    VALUES($1,'TRANSFER_SPLIT','stock_transfer',$2,$3,$4)`,
    [actor, t.id, { version: t.version, lines: t.lines }, { group_code: t.group_code, siblings, allocations }],
  );
}
