/** GDACS country attribution plus a Vietnam-area spatial guard for the local storm overlay. */
export function isVietnamStormEvent(event: {
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown>;
}): boolean {
  if (event.geometry.type !== 'Point' || !Array.isArray(event.geometry.coordinates)) return false;
  const [longitude, latitude] = event.geometry.coordinates;
  if (typeof longitude !== 'number' || typeof latitude !== 'number' ||
    !Number.isFinite(longitude) || !Number.isFinite(latitude)) return false;
  // Mainland and nearby islands; this coarse guard is not a legal maritime boundary.
  if (longitude < 101.9 || longitude > 110.3 || latitude < 8.3 || latitude > 23.7) return false;
  const iso3 = String(event.properties.iso3 ?? '').toUpperCase().split(/[^A-Z]+/);
  const country = String(event.properties.country ?? '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return iso3.includes('VNM') || /\bviet\s*nam\b/.test(country);
}
