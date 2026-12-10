import { quantityFitsScale } from '../../i18n/quantity.ts';

export function validSupplyQuantity(value: string, scale: number): boolean {
  return quantityFitsScale(value.trim(), scale) && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1000;
}

/** Invalid quantities block the command. Zero leaves an item out of the request. */
export function prepareSupplyLines<T extends { item_id: string; quantity: string }>(lines: T[], scaleOf: (id: string) => number): { lines: T[] | null; invalidItemIds: string[] } {
  const normalized = lines.map(line => ({ ...line, quantity: line.quantity.trim() }));
  const invalidItemIds = normalized.filter(line => !validSupplyQuantity(line.quantity, scaleOf(line.item_id))).map(line => line.item_id);
  const selected = normalized.filter(line => Number(line.quantity) > 0);
  return { lines: selected.length && !invalidItemIds.length ? selected : null, invalidItemIds };
}
