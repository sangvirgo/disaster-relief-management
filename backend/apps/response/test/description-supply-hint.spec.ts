import { descriptionSupplyHint } from '../src/operations/description-supply-hint';

const sos = { status: 'SUBMITTED', dispatch_code: null, needs_rescue: true, needs_relief_supplies: false };
const terms = (description: string | null) => descriptionSupplyHint({ ...sos, description });

describe('supplies mentioned in a rescue-only description', () => {
  it.each([
    ['tôi cần gạo', ['gạo']],
    ['Nhà ngập, 5 người kẹt trên mái, hết nước uống và gạo', ['nước uống', 'gạo']],
    ['Cần cứu gấp, cần nước uống', ['nước uống']],
    ['Tôi cần 10kg gạo', ['gạo']],
    ['Xin 5 thùng mì gói', ['mì gói']],
    ['Cần gấp nước uống', ['nước uống']],
  ])('finds the goods in "%s"', (description, expected) => { expect(terms(description)).toEqual(expected); });

  it.each(['Nước lũ dâng cao, cần cứu hộ gấp', 'Nhà vẫn còn gạo', 'Chúng tôi không cần gạo', 'Có người bị thương', '', null])(
    'stays silent for "%s"', (description) => { expect(terms(description)).toEqual([]); });

  it('stays silent once the need cannot be corrected or the goods are already requested', () => {
    const row = { ...sos, description: 'tôi cần gạo' };
    expect(descriptionSupplyHint({ ...row, status: 'VERIFYING' })).toEqual(['gạo']);
    expect(descriptionSupplyHint({ ...row, status: 'VERIFIED' })).toEqual([]);
    expect(descriptionSupplyHint({ ...row, needs_relief_supplies: true })).toEqual([]);
    expect(descriptionSupplyHint({ ...row, needs_rescue: false, needs_relief_supplies: true })).toEqual([]);
    expect(descriptionSupplyHint({ ...row, dispatch_code: 'ABC-1' })).toEqual([]);
  });
});
