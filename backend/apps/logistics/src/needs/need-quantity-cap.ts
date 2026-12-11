import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { decimalFromUnits, quantityUnits } from '../common/quantity';
import { estimateNeeds, type NeedEstimateNorm } from './need-estimate';

export interface CapFacts { people_affected: number | null; children_count: number | null; elderly_count: number | null }

/** Human requests are bounded by the same deterministic norm; AI cannot raise this ceiling. */
export async function assertNeedQuantityCap(manager: Pick<EntityManager, 'query'>, itemId: string, quantity: string, facts: CapFacts, savedEstimate?: string | null): Promise<void> {
  const [item] = await manager.query('SELECT i.item_type_code,i.unit_code,u.scale FROM item i JOIN unit u ON u.code=i.unit_code WHERE i.id=$1', [itemId]) as
    Array<{ item_type_code: string; unit_code: string; scale: number }>;
  if (!item) throw new AppError('ITEM_NOT_ACTIVE', { status: 409 });
  const scale = Number(item.scale);
  const norms = await manager.query(`SELECT n.* FROM need_norm n JOIN item d ON d.id=n.default_item_id
    WHERE n.active AND n.item_type_code=$1 AND d.unit_code=$2 ORDER BY (n.default_item_id=$3) DESC,n.category LIMIT 1`,
  [item.item_type_code, item.unit_code, itemId]) as NeedEstimateNorm[];
  const people = facts.people_affected && facts.people_affected > 0 ? facts.people_affected : 4;
  const children = Math.min(people, facts.children_count ?? 0);
  const elderly = Math.min(people - children, facts.elderly_count ?? 0);
  const norm = norms[0];
  let limit = BigInt(item.unit_code.toUpperCase() === 'KG' ? 5 : 10) * 10n ** BigInt(scale);
  if (norm) {
    const estimate = estimateNeeds({ people, children, elderly, lines: [{ category: norm.category, item_id: itemId }] },
      [{ ...norm, people_per_unit: norm.people_per_unit == null ? null : Number(norm.people_per_unit) }],
      [{ id: itemId, item_type_code: item.item_type_code, unit_scale: scale, status: 'ACTIVE' }]).lines[0];
    if (estimate) { const suggested = quantityUnits(estimate.quantity, scale) * 3n; if (suggested > limit) limit = suggested; }
  }
  if (savedEstimate) {
    const estimated = quantityUnits(savedEstimate, scale);
    if (estimated > limit) limit = estimated;
  }
  const ceiling = 1000n * 10n ** BigInt(scale);
  if (limit > ceiling) limit = ceiling;
  if (quantityUnits(quantity, scale) > limit) {
    const value = decimalFromUnits(limit, scale);
    throw new AppError('QUANTITY_OVER_LIMIT', { status: 400, details: { limit: value, item_id: itemId },
      userMessage: `Số lượng vượt giới hạn ${value} ${item.unit_code} cho vật phẩm này của SOS. Vui lòng điều chỉnh.` });
  }
}
