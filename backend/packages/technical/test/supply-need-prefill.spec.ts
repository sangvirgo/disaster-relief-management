import { describe, expect, it } from '@jest/globals';
import { statedSupplyCategoriesForRequest } from '../src/text/stated-supply-categories';
import { blocksAutomaticResolutionForNeed, isSupplyNeedPrefilled } from '../src/text/supply-need-prefill';

describe('supply estimate prefill rules', () => {
  it('shares the suggestion rule for alias, stated norm categories, and AI estimates', () => {
    expect(isSupplyNeedPrefilled('ESTIMATED', 'ALIAS', 'BLANKET', [])).toBe(true);
    expect(isSupplyNeedPrefilled('ESTIMATED', 'DEFAULT_BUNDLE', 'WATER', ['WATER'])).toBe(true);
    expect(isSupplyNeedPrefilled('ESTIMATED', 'GEMINI', 'WATER', ['WATER'])).toBe(false);
    expect(isSupplyNeedPrefilled('ESTIMATED', 'DEFAULT_BUNDLE', 'BLANKET', ['WATER', 'FOOD'])).toBe(false);
    expect(isSupplyNeedPrefilled('CONFIRMED', null, null, [])).toBe(true);
  });

  it('blocks an open estimate only after app supply activity and only when the form prefills it', () => {
    const base = { source: 'ESTIMATED', status: 'OPEN', statedCategories: ['WATER'] as const, hasSupplyActivity: true };
    expect(blocksAutomaticResolutionForNeed({ ...base, category: 'WATER', extractionSource: 'DEFAULT_BUNDLE' })).toBe(true);
    expect(blocksAutomaticResolutionForNeed({ ...base, category: 'WATER', extractionSource: 'DEFAULT_BUNDLE', hasSupplyActivity: false })).toBe(false);
    expect(blocksAutomaticResolutionForNeed({ ...base, category: 'BLANKET', extractionSource: 'DEFAULT_BUNDLE' })).toBe(false);
    expect(blocksAutomaticResolutionForNeed({ ...base, category: 'WATER', extractionSource: 'GEMINI' })).toBe(false);
    expect(blocksAutomaticResolutionForNeed({ ...base, category: 'WATER', extractionSource: 'ALIAS', hasSupplyActivity: false })).toBe(false);
    expect(blocksAutomaticResolutionForNeed({ ...base, status: 'FULFILLED', category: 'WATER', extractionSource: 'ALIAS' })).toBe(false);
  });

  it('uses the same dedicated-field-first categories as the mission supply suggestion', () => {
    expect(statedSupplyCategoriesForRequest('Cần mì gói và nước uống', 'Cần gạo')).toEqual(['FOOD', 'WATER']);
    expect(statedSupplyCategoriesForRequest('  ', 'Cần gạo')).toEqual(['FOOD']);
  });
});
