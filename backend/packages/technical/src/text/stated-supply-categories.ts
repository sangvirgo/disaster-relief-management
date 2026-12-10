const water = /^nuoc\b(?! (?:lu|ngap|dang dang|dang chay)\b)/u;
const food = /^(?:thuc an|do an|thuc pham(?! (?:an lien|nau com)\b)|luong thuc|gao|mi (?:goi|tom))\b/u;
const shortage = /\b(?:khong con|het|thieu|can(?: them)?|xin)(?:\s+(?:ca\s+)?|$)/u;
const declined = /\b(?:khong can|khong thieu|chua can|van con|da co|da nhan|con du|con)\b/u;
const firstGood = /^(?:nuoc|thuc an|do an|thuc pham|luong thuc|gao|mi (?:goi|tom))\b/u;

export type StatedSupplyCategory = 'WATER' | 'FOOD';

/** Recognize common reported essentials while keeping incidental mentions (such as floodwater) out of the result. */
export function statedSupplyCategories(value: string | null | undefined, dedicatedField = false): StatedSupplyCategory[] {
  const text = (value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/gu, 'd');
  const matches = new Set<StatedSupplyCategory>();
  for (const clause of text.split(/[.!?;\n]|\b(?:nhung|tuy nhien)\b/u)) {
    const sentence = clause.trim().replace(/\s+/gu, ' ');
    const marker = shortage.exec(sentence);
    const preceding = marker ? sentence.slice(0, marker.index) : sentence;
    const goods = marker && !/\b(?:khong|chua)\s*$/u.test(preceding)
      ? (firstGood.test(preceding) && marker[0].trim() === 'het' ? preceding : sentence.slice(marker.index + marker[0].length))
      : dedicatedField && !declined.test(sentence) ? sentence : '';
    if (!firstGood.test(goods)) continue;
    for (const entry of goods.split(/,|\b(?:va|voi|lan)\b/u)) {
      const item = entry.trim();
      if (declined.test(item)) continue;
      if (water.test(item)) matches.add('WATER');
      if (food.test(item)) matches.add('FOOD');
    }
  }
  return [...matches];
}
