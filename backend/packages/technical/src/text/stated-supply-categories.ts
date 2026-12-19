const water = /^nuoc\b(?! (?:lu|ngap|dang dang|dang chay)\b)/u;
const food = /^(?:thuc an|do an|thuc pham(?! (?:an lien|nau com)\b)|luong thuc|gao|mi (?:goi|tom))\b/u;
export const supplyShortage = /\b(?:khong con|het|thieu|can(?: them)?|xin)(?:\s+(?:ca\s+)?|$)/u;
export const supplyDeclined = /\b(?:khong can|khong thieu|chua can|van con|da co|da nhan|con du|con)\b/u;
const firstGood = /^(?:nuoc|thuc an|do an|thuc pham|luong thuc|gao|mi (?:goi|tom))\b/u;

export function normalizeSupplyText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/gu, 'd');
}

export type StatedSupplyCategory = 'WATER' | 'FOOD';

/** Use the dedicated reported-items field when present, otherwise the currently approved description. */
export function statedSupplyCategoriesForRequest(
  reliefItemsText: string | null | undefined,
  approvedDescription: string | null | undefined,
): StatedSupplyCategory[] {
  return reliefItemsText?.trim()
    ? statedSupplyCategories(reliefItemsText, true)
    : statedSupplyCategories(approvedDescription);
}

/** Recognize common reported essentials while keeping incidental mentions (such as floodwater) out of the result. */
export function statedSupplyTerms(value: string | null | undefined, dedicatedField = false): string[] {
  const text = normalizeSupplyText(value);
  const matches = new Set<string>();
  for (const clause of text.split(/[.!?;\n]|\b(?:nhung|tuy nhien)\b/u)) {
    const sentence = clause.trim().replace(/\s+/gu, ' ');
    const marker = supplyShortage.exec(sentence);
    const preceding = marker ? sentence.slice(0, marker.index) : sentence;
    const goods = marker && !/\b(?:khong|chua)\s*$/u.test(preceding)
      ? (firstGood.test(preceding) && marker[0].trim() === 'het' ? preceding : sentence.slice(marker.index + marker[0].length))
      : dedicatedField && !supplyDeclined.test(sentence) ? sentence : '';
    if (!firstGood.test(goods)) continue;
    for (const entry of goods.split(/,|\b(?:va|voi|lan)\b/u)) {
      const item = entry.trim();
      if (supplyDeclined.test(item)) continue;
      if (water.test(item)) matches.add('nước uống');
      if (food.test(item)) matches.add(item.startsWith('mi goi') ? 'mì gói' : item.startsWith('mi tom') ? 'mì tôm' : item.startsWith('gao') ? 'gạo' : 'thực phẩm');
    }
  }
  return [...matches];
}

export function statedSupplyCategories(value: string | null | undefined, dedicatedField = false): StatedSupplyCategory[] {
  return [...new Set(statedSupplyTerms(value, dedicatedField).map(term => term === 'nước uống' ? 'WATER' as const : 'FOOD' as const))];
}
