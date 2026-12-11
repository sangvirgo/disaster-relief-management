import type { StatedSupplyCategory } from './stated-supply-categories';

export function isStatedSupplyEstimate(
  extractionSource: string | null | undefined,
  category: string | null | undefined,
  statedCategories: readonly StatedSupplyCategory[],
): boolean {
  return extractionSource === 'ALIAS' || (extractionSource !== 'GEMINI' &&
    category != null && statedCategories.includes(category as StatedSupplyCategory));
}

export function isSupplyNeedPrefilled(
  source: string,
  extractionSource: string | null | undefined,
  category: string | null | undefined,
  statedCategories: readonly StatedSupplyCategory[],
): boolean {
  return source !== 'ESTIMATED' || isStatedSupplyEstimate(extractionSource, category, statedCategories);
}

export function blocksAutomaticResolutionForNeed(input: {
  source: string;
  status: string;
  extractionSource?: string | null;
  category?: string | null;
  statedCategories: readonly StatedSupplyCategory[];
  hasSupplyActivity: boolean;
}): boolean {
  if (!['OPEN', 'PARTIALLY_FULFILLED'].includes(input.status)) return false;
  return input.source !== 'ESTIMATED' || (input.hasSupplyActivity &&
    isStatedSupplyEstimate(input.extractionSource, input.category, input.statedCategories));
}
