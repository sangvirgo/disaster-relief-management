import { describe, expect, it } from '@jest/globals';
import { aliasItemOrder, defaultBundleLines, mapItemsToLines, mapReliefItemLines } from '../src/need-extraction/need-extraction.logic';
import type { ExtractionCatalogItem, ExtractionNorm } from '../src/need-extraction/need-extraction.types';

const waterId = '44444444-4444-4444-8444-444444444444';
const riceId = '45454545-4545-4545-8545-454545454545';
const noodleId = '47474747-4747-4747-8747-474747474747';
const noodle2Id = '48484848-4848-4848-8848-484848484848';
const blanketId = '46464646-4646-4646-8646-464646464646';
const soapId = '49494949-4949-4949-8949-494949494949';

const catalog: ExtractionCatalogItem[] = [
  { id: waterId, name: 'Nước uống đóng chai', item_type_code: 'NUOC_UONG', aliases: ['nước uống', 'nuoc uong'] },
  { id: riceId, name: 'Gạo', item_type_code: 'LUONG_THUC', aliases: ['gạo tẻ'] },
  { id: noodleId, name: 'Mì gói', item_type_code: 'LUONG_THUC', aliases: ['mì tôm', 'mi tom'] },
  { id: noodle2Id, name: 'Phở ăn liền', item_type_code: 'LUONG_THUC', aliases: ['phở gói'] },
  { id: blanketId, name: 'Chăn mền', item_type_code: 'CHAN_MEN', aliases: ['chăn'] },
  { id: soapId, name: 'Xà phòng', item_type_code: 'VE_SINH', aliases: [] },
];
const byId = new Map(catalog.map((item) => [item.id, item]));

const norms: ExtractionNorm[] = [
  { category: 'WATER', item_type_code: 'NUOC_UONG', in_default_bundle: true, default_item_id: waterId },
  { category: 'FOOD', item_type_code: 'LUONG_THUC', in_default_bundle: true, default_item_id: riceId },
  { category: 'BLANKET', item_type_code: 'CHAN_MEN', in_default_bundle: false, default_item_id: blanketId },
];

describe('mapItemsToLines', () => {
  it('gives one line per category: the first mentioned item wins and the rest are only noted', () => {
    const mapped = mapItemsToLines([noodleId, riceId, noodle2Id], byId, norms);
    expect(mapped.lines).toEqual([{ category: 'FOOD', item_id: noodleId }]);
    expect(mapped.mentioned).toEqual([
      { item_id: noodleId, category: 'FOOD' },
      { item_id: riceId, category: 'FOOD' },
      { item_id: noodle2Id, category: 'FOOD' },
    ]);
  });

  it('keeps items whose type has no active norm as mentioned only', () => {
    const mapped = mapItemsToLines([soapId, waterId], byId, norms);
    expect(mapped.lines).toEqual([{ category: 'WATER', item_id: waterId }]);
    expect(mapped.mentioned).toContainEqual({ item_id: soapId, category: null });
  });

  it('never emits a quantity field', () => {
    const mapped = mapItemsToLines([waterId, riceId], byId, norms);
    for (const line of mapped.lines) expect(Object.keys(line).sort()).toEqual(['category', 'item_id']);
  });
});

describe('aliasItemOrder', () => {
  it('orders matched items by where their alias first appears in the text', () => {
    expect(aliasItemOrder('cần mì tôm và nước uống', catalog)).toEqual([noodleId, waterId]);
    expect(aliasItemOrder('cần nước uống và mì tôm', catalog)).toEqual([waterId, noodleId]);
  });

  it('matches whole phrases only', () => {
    expect(aliasItemOrder('nuocmam', catalog)).toEqual([]);
  });
});

describe('defaultBundleLines', () => {
  it('uses every active norm flagged for the bundle, with its default item', () => {
    expect(defaultBundleLines(byId, norms)).toEqual([
      { category: 'FOOD', item_id: riceId },
      { category: 'WATER', item_id: waterId },
    ]);
  });
});

describe('relief item handover', () => {
  it('maps verified names through aliases and leaves quantities to norms', () => {
    const result = mapReliefItemLines({ text: 'cần thực phẩm', catalog, norms,
      itemLines: [{ name: 'mì tôm', category: 'FOOD', quantity: '100', unit: 'gói' }],
    });
    expect(result.lines).toEqual([{ category: 'FOOD', item_id: noodleId }]);
  });

  it('uses the default bundle for an unknown name', () => {
    expect(mapReliefItemLines({ text: null, catalog, norms,
      itemLines: [{ name: 'đồ lặt vặt', category: 'UNKNOWN', quantity: '', unit: '' }],
    })).toMatchObject({
      basis: { source: 'DEFAULT_BUNDLE', unmatched_terms: ['đồ lặt vặt'] },
      lines: defaultBundleLines(byId, norms),
    });
  });

  it('uses the stated essentials fallback without ordering goods the household still has', () => {
    expect(mapReliefItemLines({ text: 'Còn chăn nhưng hết nước và thức ăn', catalog, norms }).lines)
      .toEqual([{ category: 'WATER', item_id: waterId }, { category: 'FOOD', item_id: riceId }]);
  });
});
