import { describe, expect, it, jest } from '@jest/globals';
import { assertNeedQuantityCap } from '../src/needs/need-quantity-cap';
import { CatalogService } from '../src/catalog/catalog.service';
import { NeedNormsService } from '../src/needs/need-norms.service';

describe('evening findings: quantity and catalog boundaries', () => {
  const session = { userId: 'operator', grants: [{ role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' }] };
  const sessions = { require: async () => session };
  it.each(['qty_adult', 'qty_child', 'qty_elderly', 'fixed_quantity', 'people_per_unit'])(
    'G37 rejects excessive %s before changing a norm', async field => {
      const transaction = jest.fn();
      const service = new NeedNormsService({ transaction } as never, sessions as never);
      await expect(service.update('norm', { expected_version: 1, [field]: '999999999' } as never, {} as never))
        .rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
      expect(transaction).not.toHaveBeenCalled();
    });
  it('G41 refuses an unknown unit before inserting an item', async () => {
    const query = jest.fn(async () => []);
    const idempotency = { execute: async (_db: unknown, command: { execute(manager: unknown): Promise<unknown> }) => command.execute({ query }) };
    const service = new CatalogService({} as never, idempotency as never, sessions as never);
    await expect(service.createItem({ name: 'Gạo thử nghiệm', unit_code: 'XXX', item_type_code: 'LUONG_THUC' },
      { idempotencyKey: '00000000-0000-4000-8000-000000000001' } as never))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400, fieldErrors: { unit_code: expect.any(Array) } });
  });
  function manager(unit = 'KG', scale = 3, norm = true) {
    return { query: async (sql: string) => sql.includes('FROM item i') ? [{ name: 'Gạo', item_type_code: 'FOOD', unit_code: unit, unit_name: unit === 'CAI' ? 'cái' : unit.toLowerCase(), scale }] : norm ? [{
      id: 'norm', category: 'FOOD', item_type_code: 'FOOD', quantity_basis: 'BY_GROUP',
      qty_adult: '1', qty_child: '0.5', qty_elderly: '1', people_per_unit: null, fixed_quantity: null,
      default_item_id: 'rice', active: true, version: 1,
    }] : [] };
  }
  const facts = { people_affected: 2, children_count: 0, elderly_count: 0 };
  it('G19/G36 caps two people at three times the norm, including decimal boundary', async () => {
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '6.000', facts)).resolves.toBeUndefined();
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '6.001', facts)).rejects.toMatchObject({ code: 'QUANTITY_OVER_LIMIT', details: { limit: '6.000' } });
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '999999', facts)).rejects.toMatchObject({ code: 'QUANTITY_OVER_LIMIT' });
  });
  it('tells the team how much more it may still request for the SOS', async () => {
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '6.001', facts)).rejects.toMatchObject({
      details: { remaining: '6.000' }, userMessage: expect.stringContaining('tối đa 6 kg') });
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '7', facts, null, 4000n)).rejects.toMatchObject({
      details: { limit: '6.000', remaining: '2.000' }, userMessage: expect.stringContaining('chỉ còn xin thêm được 2 kg') });
  });
  it('uses the Vietnamese unit label for the total and remaining quantity', async () => {
    await expect(assertNeedQuantityCap(manager('CAI', 0, false) as never, 'blanket', '99', facts, null, 2n))
      .rejects.toMatchObject({ code: 'QUANTITY_OVER_LIMIT', userMessage: expect.stringMatching(/10 cái.*8 cái/u) });
  });
  it('uses the kg floor and defaults missing household size to four', async () => {
    await expect(assertNeedQuantityCap(manager('KG', 3, false) as never, 'rice', '5', facts)).resolves.toBeUndefined();
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '12', { ...facts, people_affected: null })).resolves.toBeUndefined();
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '12.001', { ...facts, people_affected: null })).rejects.toMatchObject({ code: 'QUANTITY_OVER_LIMIT' });
  });
  it('keeps twelve estimated bottles requestable for a four-person household despite the ten-unit floor', async () => {
    const db = manager('CHAI', 0, false) as never;
    const household = { ...facts, people_affected: 4 };
    for (const quantity of ['12', '10', '9', '6', '1']) {
      await expect(assertNeedQuantityCap(db, 'water', quantity, household, '12')).resolves.toBeUndefined();
    }
    await expect(assertNeedQuantityCap(db, 'water', '13', household, '12'))
      .rejects.toMatchObject({ code: 'QUANTITY_OVER_LIMIT', details: { limit: '12' } });
  });
  it('retains the absolute ceiling for large households', async () => {
    await expect(assertNeedQuantityCap(manager() as never, 'rice', '1001', { ...facts, people_affected: 10000 })).rejects.toMatchObject({ code: 'QUANTITY_OVER_LIMIT', details: { limit: '1000.000' } });
  });
});
