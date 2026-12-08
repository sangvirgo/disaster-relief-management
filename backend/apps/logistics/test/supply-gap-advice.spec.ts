import { describe, expect, it } from '@jest/globals';
import { daysOfStock, stormSeason } from '../src/supply-gaps/storm-season';
import { AdviceInput, GapFact, parseAdvice, ruleAdvice } from '../src/supply-gaps/supply-gap-advice.logic';

const gap = (ref: string, over: Partial<GapFact> = {}): GapFact => ({
  ref, item: ref, unit: 'kg', severity: 'RED', shortage: '10', free_stock: '0', pledged: '0', estimated_extra_need: '0',
  backup_has_stock: false, issued_last_30_days: '0', days_of_stock: null, region: 'Nam Bộ', storm_season_now_or_next_month: true, ...over,
});
const input: AdviceInput = { gaps: [gap('g1'), gap('g2', { severity: 'YELLOW' })], weather_warnings: [], catalog: ['Chăn', 'g1'] };

describe('supply gap advice', () => {
  it('keeps the model order, rejects contradicted actions and figures, and covers skipped gaps', () => {
    const advice = parseAdvice({ rows: [
      { ref: 'g2', action: 'OPEN_DRIVE', reason: 'Nên mở đợt quyên góp ngay.' },
      { ref: 'g1', action: 'OPEN_DRIVE', reason: 'Cần thêm 500 thùng gấp.' },
      { ref: 'g9', action: 'MONITOR', reason: 'Không có trong danh sách.' },
    ], prepare: ['Chăn', 'g1', 'Vàng'] }, input)!;
    expect(advice.rows.map(({ ref, action }) => [ref, action])).toEqual([['g1', 'OPEN_DRIVE'], ['g2', 'MONITOR']]);
    expect(advice.rows[0]!.reason).not.toMatch(/\d/u);
    expect(advice.prepare).toEqual(['Chăn']);
  });

  it('never suggests a backup warehouse that does not exist, and returns null for unusable output', () => {
    expect(parseAdvice({ rows: [{ ref: 'g1', action: 'USE_BACKUP', reason: 'Lấy từ kho dự phòng.' }] }, input)).toBeNull();
    expect(parseAdvice('x', input)).toBeNull();
    expect(ruleAdvice(input).rows.map((row) => row.action)).toEqual(['OPEN_DRIVE', 'MONITOR']);
  });

  it('estimates days of stock, raised in the storm season', () => {
    expect(stormSeason(10, 12)).toEqual({ region: 'Nam Bộ', inOrNear: true });
    expect(stormSeason(21, 12).inOrNear).toBe(false);
    expect(daysOfStock(100, 150, true)).toBe(13);
    expect(daysOfStock(100, 0, true)).toBeNull();
  });
});
