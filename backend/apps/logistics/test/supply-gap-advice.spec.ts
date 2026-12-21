import { describe, expect, it } from '@jest/globals';
import { daysOfStock, floodSeason, nearestArea } from '../src/supply-gaps/hazard-areas';
import { AdviceInput, GapFact, parseAdvice, ruleAdvice } from '../src/supply-gaps/supply-gap-advice.logic';

const gap = (ref: string, over: Partial<GapFact> = {}): GapFact => ({
  ref, item: ref, unit: 'kg', severity: 'RED', shortage: '10', free_stock: '0', pledged: '0', estimated_extra_need: '0',
  backup_has_stock: false, issued_last_30_days: '0', days_of_stock: null, region: 'Huế', area_hazards: ['FLOOD'], flood_season_now_or_soon: true, forecast_24h: null, ...over,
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

  it('uses the legal flood season of the nearest area and raises demand in season', () => {
    expect(nearestArea(16.46, 107.59).name).toBe('Huế');
    expect(floodSeason('QUANG_BINH_NINH_THUAN', '2026-12-15')).toEqual({ label: '01/09 – 15/12', active: true, soon: true });
    expect(floodSeason('QUANG_BINH_NINH_THUAN', '2026-12-16').soon).toBe(false);
    expect(floodSeason('NORTH', '2026-06-01')).toMatchObject({ active: false, soon: true });
    expect(daysOfStock(100, 150, true, 1.5)).toBe(13);
    expect(daysOfStock(100, 150, true, 2)).toBe(10);
    expect(daysOfStock(100, 0, true, 2)).toBeNull();
  });
});
