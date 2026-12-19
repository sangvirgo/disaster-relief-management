import type { ReliefItemLine } from '../integrations/response/response-supply-candidates.client';
import { matchAliases, normalizeAlias } from '../catalog/item-aliases';
import { sanitizeReliefText } from './need-text-sanitizer';
import type {
  ExtractionBasis, ExtractionCatalogItem, ExtractionLine, ExtractionNorm, ExtractionOutcome,
} from './need-extraction.types';
import type { NeedReasonCode } from '../needs/need-reasons';
import { statedSupplyCategories } from '@c48/technical/text/stated-supply-categories';

export const EXTRACTION_MAX_CATALOG_ITEMS = 300;
const EXTRACTION_MAX_TERM_LENGTH = 60;
const HAS_OR_DECLINES = /(?<!\p{L})(?:(?<!không )còn|không cần|chưa cần|không thiếu|đã nhận|đã có|đủ)(?!\p{L})/iu;

/** Items in order of first mention. The alias matcher gives membership; the position of the alias gives the order. */
export function aliasItemOrder(text: string, catalog: readonly ExtractionCatalogItem[]): string[] {
  const withNames = catalog.map(item => ({ ...item, aliases: [item.name, ...item.aliases] }));
  const matched = new Set(matchAliases(text, withNames));
  const haystack = ` ${normalizeAlias(text).replace(/[^\p{L}\p{N}\s]/gu, ' ')} `;
  return withNames
    .filter((item) => matched.has(item.id))
    .map((item) => {
      const positions = item.aliases
        .map((alias) => normalizeAlias(alias))
        .filter((needle) => needle !== '')
        .map((needle) => haystack.indexOf(` ${needle} `))
        .filter((position) => position >= 0);
      return { id: item.id, nameLength: item.name.length, position: positions.length ? Math.min(...positions) : Number.MAX_SAFE_INTEGER };
    })
    .sort((left, right) => left.position - right.position || left.nameLength - right.nameLength)
    .map((entry) => entry.id);
}

export interface MappedItems {
  lines: ExtractionLine[];
  mentioned: Array<{ item_id: string; category: string | null }>;
}

/**
 * One line per category. Items are visited in mention order: the first item of a category becomes that category's line,
 * and every other mentioned item stays in `mentioned` only. Nothing is split and nothing is summed.
 */
export function mapItemsToLines(
  orderedItemIds: readonly string[],
  catalog: ReadonlyMap<string, ExtractionCatalogItem>,
  norms: readonly ExtractionNorm[],
): MappedItems {
  const chosen = new Map<string, string>();
  const mentioned: MappedItems['mentioned'] = [];
  for (const itemId of orderedItemIds) {
    const item = catalog.get(itemId);
    if (!item) continue;
    const exact = norms.filter(norm => norm.default_item_id === item.id);
    const representedType = !exact.length && [...chosen.values()].some(id => catalog.get(id)?.item_type_code === item.item_type_code);
    const categories = (exact.length ? exact : norms.filter(norm => norm.item_type_code === item.item_type_code))
      .map((norm) => norm.category)
      .sort();
    if (categories.length === 0) {
      mentioned.push({ item_id: itemId, category: null });
      continue;
    }
    mentioned.push({ item_id: itemId, category: categories[0]! });
    if (representedType) continue;
    for (const category of categories) {
      if (!chosen.has(category)) chosen.set(category, itemId);
    }
  }
  return {
    lines: [...chosen].map(([category, item_id]) => ({ category, item_id })),
    mentioned,
  };
}

/** Default bundle: every active norm flagged in_default_bundle whose default item is an ACTIVE catalog item. */
export function defaultBundleLines(catalog: ReadonlyMap<string, ExtractionCatalogItem>, norms: readonly ExtractionNorm[]): ExtractionLine[] {
  return norms
    .filter((norm) => norm.in_default_bundle && norm.default_item_id !== null && catalog.has(norm.default_item_id))
    .map((norm) => ({ category: norm.category, item_id: norm.default_item_id! }))
    .sort((left, right) => left.category.localeCompare(right.category));
}

function basis(source: ExtractionBasis['source'], reasons: NeedReasonCode[], unmatchedTerms: string[],
  mentioned: ExtractionBasis['mentioned_items'], model?: string): ExtractionBasis {
  const reasonCodes = [...reasons];
  if (unmatchedTerms.length > 0) reasonCodes.push('UNMATCHED_TERMS');
  return {
    source,
    reason_codes: reasonCodes,
    unmatched_terms: unmatchedTerms,
    mentioned_items: mentioned,
    ...(model ? { model } : {}),
  };
}

function mapNamedItems(text: string, catalog: ReadonlyMap<string, ExtractionCatalogItem>, norms: readonly ExtractionNorm[]): MappedItems {
  const wanted = text.split(/[,.;!?]|\bnhưng\b|tuy nhiên/iu).filter(clause => !HAS_OR_DECLINES.test(clause)).join(' ');
  const named = mapItemsToLines(aliasItemOrder(wanted, [...catalog.values()]), catalog, norms);
  for (const category of statedSupplyCategories(text, true)) {
    const norm = norms.find(entry => entry.category === category);
    if (!norm?.default_item_id || !catalog.has(norm.default_item_id) ||
        named.lines.some(line => catalog.get(line.item_id)?.item_type_code === norm.item_type_code)) continue;
    named.lines.push({ category, item_id: norm.default_item_id });
    named.mentioned.push({ item_id: norm.default_item_id, category });
  }
  return named;
}

/** Match only unambiguous names. Norms determine quantities independently of the text. */
export function mapReliefItemLines(
  input: { text: string | null | undefined; itemLines?: readonly ReliefItemLine[] | undefined; catalog: readonly ExtractionCatalogItem[]; norms: readonly ExtractionNorm[] },
): ExtractionOutcome {
  const catalog = new Map(input.catalog.map(item => [item.id, item]));
  const unmatched: string[] = [];
  const ids: string[] = [];
  for (const line of input.itemLines ?? []) {
    const name = normalizeAlias(line.name);
    const exact = input.catalog.filter(item => [item.name, ...item.aliases].some(alias => normalizeAlias(alias) === name));
    const matches = exact.length ? exact.map(item => item.id) : aliasItemOrder(line.name, input.catalog);
    if (matches.length === 1) {
      const id = matches[0]!;
      if (!ids.includes(id)) ids.push(id);
    } else {
      unmatched.push(sanitizeReliefText(line.name).slice(0, EXTRACTION_MAX_TERM_LENGTH));
    }
  }
  const named = input.itemLines?.length
    ? mapItemsToLines(ids, catalog, input.norms)
    : mapNamedItems(sanitizeReliefText(input.text), catalog, input.norms);
  return named.lines.length
    ? { basis: basis('ALIAS', ['ALIAS_MATCHED'], unmatched, named.mentioned), lines: named.lines }
    : { basis: basis('DEFAULT_BUNDLE', ['DEFAULT_BUNDLE_USED'], unmatched, named.mentioned), lines: defaultBundleLines(catalog, input.norms) };
}
