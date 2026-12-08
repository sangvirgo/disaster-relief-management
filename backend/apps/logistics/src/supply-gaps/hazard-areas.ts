/**
 * Planning basis for supply advice. Flood seasons are the legal definition in Decision 18/2021/QD-TTg, article 5
 * clause 27. The hazard-prone area list is a coarse project reference compiled for planning, not an official
 * zoning and not a forecast. Province names follow the units used by that decision (before the 2025 merger).
 */
export type Hazard = 'FLOOD' | 'STORM' | 'FLASH_FLOOD' | 'LANDSLIDE' | 'RIVERBANK';
type Basin = 'NORTH' | 'THANH_HOA_HA_TINH' | 'QUANG_BINH_NINH_THUAN' | 'SOUTH_HIGHLANDS';

/** [month, day] bounds, inclusive. */
const SEASONS: Record<Basin, { start: [number, number]; end: [number, number] }> = {
  NORTH: { start: [6, 15], end: [10, 31] },
  THANH_HOA_HA_TINH: { start: [7, 1], end: [11, 30] },
  QUANG_BINH_NINH_THUAN: { start: [9, 1], end: [12, 15] },
  SOUTH_HIGHLANDS: { start: [6, 15], end: [11, 30] },
};

export interface HazardArea {
  name: string;
  latitude: number;
  longitude: number;
  basin: Basin;
  hazards: readonly Hazard[];
}

const area = (name: string, latitude: number, longitude: number, basin: Basin, ...hazards: Hazard[]): HazardArea =>
  ({ name, latitude, longitude, basin, hazards });

/** North to south. */
export const HAZARD_AREAS: readonly HazardArea[] = [
  area('Hà Giang', 22.824, 104.984, 'NORTH', 'FLASH_FLOOD', 'LANDSLIDE'),
  area('Lào Cai', 22.486, 103.971, 'NORTH', 'FLASH_FLOOD', 'LANDSLIDE'),
  area('Yên Bái', 21.705, 104.875, 'NORTH', 'FLOOD', 'FLASH_FLOOD', 'LANDSLIDE'),
  area('Điện Biên', 21.386, 103.02, 'NORTH', 'FLASH_FLOOD', 'LANDSLIDE'),
  area('Thái Nguyên', 21.594, 105.848, 'NORTH', 'FLOOD', 'LANDSLIDE'),
  area('Hà Nội', 21.029, 105.854, 'NORTH', 'FLOOD'),
  area('Quảng Ninh', 20.951, 107.073, 'NORTH', 'STORM', 'FLOOD', 'LANDSLIDE'),
  area('Hải Phòng', 20.845, 106.688, 'NORTH', 'STORM', 'FLOOD'),
  area('Thanh Hóa', 19.807, 105.776, 'THANH_HOA_HA_TINH', 'STORM', 'FLOOD', 'FLASH_FLOOD'),
  area('Nghệ An', 18.678, 105.681, 'THANH_HOA_HA_TINH', 'STORM', 'FLOOD', 'FLASH_FLOOD'),
  area('Hà Tĩnh', 18.343, 105.906, 'THANH_HOA_HA_TINH', 'STORM', 'FLOOD'),
  area('Quảng Bình', 17.468, 106.622, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD'),
  area('Quảng Trị', 16.816, 107.1, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD', 'LANDSLIDE'),
  area('Huế', 16.464, 107.591, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD', 'LANDSLIDE'),
  area('Đà Nẵng', 16.054, 108.202, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD'),
  area('Quảng Nam', 15.574, 108.474, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD', 'LANDSLIDE'),
  area('Quảng Ngãi', 15.121, 108.804, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD', 'LANDSLIDE'),
  area('Bình Định', 13.782, 109.219, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD'),
  area('Phú Yên', 13.095, 109.321, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD'),
  area('Khánh Hòa', 12.238, 109.196, 'QUANG_BINH_NINH_THUAN', 'STORM', 'FLOOD', 'LANDSLIDE'),
  area('Gia Lai', 13.983, 108.0, 'SOUTH_HIGHLANDS', 'FLASH_FLOOD', 'LANDSLIDE'),
  area('Lâm Đồng', 11.94, 108.458, 'SOUTH_HIGHLANDS', 'FLASH_FLOOD', 'LANDSLIDE'),
  area('TP. Hồ Chí Minh', 10.777, 106.701, 'SOUTH_HIGHLANDS', 'FLOOD'),
  area('Đồng Tháp', 10.46, 105.633, 'SOUTH_HIGHLANDS', 'FLOOD', 'RIVERBANK'),
  area('An Giang', 10.386, 105.435, 'SOUTH_HIGHLANDS', 'FLOOD', 'RIVERBANK'),
  area('Cần Thơ', 10.045, 105.747, 'SOUTH_HIGHLANDS', 'FLOOD', 'RIVERBANK'),
  area('Cà Mau', 9.176, 105.15, 'SOUTH_HIGHLANDS', 'STORM', 'FLOOD', 'RIVERBANK'),
];

export const HISTORY_DAYS = 30;
const SEASON_DEMAND_FACTOR = 1.5;
const SOON_DAYS = 30;

export function nearestArea(latitude: number, longitude: number): HazardArea {
  const scale = Math.cos(latitude * Math.PI / 180);
  const distance = (a: HazardArea): number => (a.latitude - latitude) ** 2 + ((a.longitude - longitude) * scale) ** 2;
  return HAZARD_AREAS.reduce((best, next) => (distance(next) < distance(best) ? next : best));
}

/** `date` is a calendar day in Vietnam as YYYY-MM-DD. `soon` also covers a season starting within 30 days. */
export function floodSeason(basin: Basin, date: string): { label: string; active: boolean; soon: boolean } {
  const { start, end } = SEASONS[basin];
  const key = ([month, day]: [number, number]): number => month * 100 + day;
  const inside = (value: Date): boolean => {
    const current = key([value.getUTCMonth() + 1, value.getUTCDate()]);
    return current >= key(start) && current <= key(end);
  };
  const today = new Date(`${date}T00:00:00Z`);
  const active = inside(today);
  const text = ([month, day]: [number, number]): string => `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
  return { label: `${text(start)} – ${text(end)}`, active, soon: active || inside(new Date(today.getTime() + SOON_DAYS * 86_400_000)) };
}

/** Days the free stock lasts at the recent issue rate, raised in season. Null when nothing was issued recently. */
export function daysOfStock(available: number, issued: number, inSeason: boolean): number | null {
  if (issued <= 0) return null;
  return Math.floor(Math.max(0, available) / (issued / HISTORY_DAYS * (inSeason ? SEASON_DEMAND_FACTOR : 1)));
}
