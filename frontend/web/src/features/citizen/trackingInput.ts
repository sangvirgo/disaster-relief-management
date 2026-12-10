import type { Point } from '../../maps/LocationPicker';

export function normalizeTrackingCode(value: string): string {
  return value.trim().toUpperCase().slice(0, 10);
}

export function trackingLocationChanged(point: Point | null, baseline: Point | null): boolean {
  return point !== null && (point.latitude !== baseline?.latitude || point.longitude !== baseline?.longitude);
}
