import { normalizeSupplyText, statedSupplyTerms } from '@c48/technical/text/stated-supply-categories';

const amount = /\b(?:gap|them|\d+|vai|it|mot it|mot chut)\s+(?:(?:kg|ky|ki|lo|thung|goi|chai|lit|bao|hop|can|binh)\s+)?(?=(?:nuoc|gao|mi goi|mi tom|thuc an|do an|thuc pham|luong thuc)\b)/gu;
const attachedUnit = /\b(\d+)(kg|ky|ki|l|lit)\b/gu;

/**
 * Supplies a rescue-only report asks for in its description, shown as a reminder while the need can still be corrected.
 * Information only: it never changes the need, the priority or the AI input. An SOS already split at intake has its own
 * relief branch, so it gets no reminder.
 */
export function descriptionSupplyHint(row: {
  status: string; dispatch_code?: string | null; description?: string | null;
  needs_rescue?: boolean | null; needs_relief_supplies?: boolean | null;
}): string[] {
  if (!['SUBMITTED', 'VERIFYING'].includes(row.status) || row.dispatch_code || !row.needs_rescue || row.needs_relief_supplies) return [];
  const text = normalizeSupplyText(row.description).replace(attachedUnit, '$1 kg').replace(amount, '');
  // The shared reader looks at one shortage phrase per sentence, so each comma part is read on its own as well.
  return [...new Set([text, ...text.split(',')].flatMap((part) => statedSupplyTerms(part)))];
}
