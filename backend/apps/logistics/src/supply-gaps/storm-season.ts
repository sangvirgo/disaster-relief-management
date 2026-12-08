/**
 * Coarse planning assumption about when each coast is usually hit by storms; not a forecast of any storm.
 * North to south: a place belongs to the first region whose southern limit it is above.
 */
const REGIONS = [
  { name: 'Bắc Bộ', minLat: 20, months: [6, 7, 8, 9] },
  { name: 'Bắc Trung Bộ', minLat: 16, months: [8, 9, 10, 11] },
  { name: 'Nam Trung Bộ và Tây Nguyên', minLat: 11.5, months: [9, 10, 11, 12] },
  { name: 'Nam Bộ', minLat: -90, months: [10, 11, 12] },
] as const;

export const HISTORY_DAYS = 30;
const SEASON_DEMAND_FACTOR = 1.5;

export function stormSeason(latitude: number, month: number): { region: string; inOrNear: boolean } {
  const region = REGIONS.find(({ minLat }) => latitude >= minLat) ?? REGIONS[REGIONS.length - 1]!;
  const months: readonly number[] = region.months;
  return { region: region.name, inOrNear: months.includes(month) || months.includes((month % 12) + 1) };
}

/** Days the free stock lasts at the recent issue rate, raised in season. Null when nothing was issued recently. */
export function daysOfStock(available: number, issued: number, inSeason: boolean): number | null {
  if (issued <= 0) return null;
  return Math.floor(Math.max(0, available) / (issued / HISTORY_DAYS * (inSeason ? SEASON_DEMAND_FACTOR : 1)));
}
