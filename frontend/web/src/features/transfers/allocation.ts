import { amount, type Source, type Transfer } from './model.ts';

export type Edits = Record<string, Record<string, string>>;
export function planAllocations(items: Transfer['lines'], sources: Source[], edits: Edits) {
  const allocated = new Map<string, { item_id: string; quantity: string }[]>();
  const plans = items.map((item) => {
    const factor = 10 ** item.unit_scale;
    const required = Math.round(Number(item.quantity) * factor);
    let total = 0;
    let capacity = 0;
    const rows = sources.flatMap((source) => {
      if (!source.eligible) return [];
      const stock = source.lines.find((line) => line.item_id === item.item_id);
      if (!stock || !(Number(stock.available) > 0)) return [];
      const current = edits[item.item_id]?.[source.id] ?? String(Number(stock.suggested));
      const value = amount(current, item.unit_scale, true);
      const units = Math.round(Number(value) * factor);
      const available = Math.round(Number(stock.available) * factor);
      const error =
        value === null ? 'Sai số lượng hoặc đơn vị' : units > available ? 'Vượt tồn khả dụng' : '';
      capacity += available;
      if (value && !error && units > 0) {
        const lines = allocated.get(source.id) ?? [];
        lines.push({ item_id: item.item_id, quantity: value });
        allocated.set(source.id, lines);
        total += units;
      }
      return [{ source, stock, current, error }];
    });
    return {
      item,
      rows,
      total: total / factor,
      gap: (required - total) / factor,
      shortage: Math.max(0, required - capacity) / factor,
    };
  });
  const allocations = sources.flatMap((s) => {
    const lines = allocated.get(s.id);
    return lines ? [{ source_warehouse_id: s.id, lines }] : [];
  });
  return {
    plans,
    allocations,
    valid:
      allocations.length > 0 &&
      allocations.length <= 30 &&
      plans.every((p) => p.gap === 0 && !p.rows.some((r) => r.error)),
  };
}
