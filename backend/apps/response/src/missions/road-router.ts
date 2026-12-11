import { Injectable } from '@nestjs/common';
import { geodesicM, type RoadMatrix, type RoutePoint } from './route-optimizer';

// Flooded areas are often a few hundred metres from a drivable road; the last stretch is covered on foot or by boat.
const MAX_OFF_ROAD_M = 1500;

function checkRoadAccess(points: Pick<RoutePoint, 'latitude' | 'longitude'>[], waypoints: unknown) {
  const snapped = waypoints as Array<{ location?: number[]; distance: number }>;
  if (
    !Array.isArray(snapped) ||
    snapped.length !== points.length ||
    snapped.some((point, index) =>
      !point.location || point.location.length !== 2 || !point.location.every(Number.isFinite) ||
      !Number.isFinite(point.distance) || point.distance > MAX_OFF_ROAD_M ||
      geodesicM(points[index]!, { longitude: point.location[0]!, latitude: point.location[1]! }) > MAX_OFF_ROAD_M)
  ) throw new Error('ROUTE_POINT_UNREACHABLE');
}

@Injectable()
export class RoadRouter {
  private tail: Promise<unknown> = Promise.resolve();
  private lastCall = 0;
  private async request(path: string): Promise<Record<string, unknown>> {
    const work = this.tail.then(async () => {
      const delay = 1100 - (Date.now() - this.lastCall);
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      this.lastCall = Date.now();
      const base = process.env.C48_ROUTING_URL || 'https://router.project-osrm.org';
      const response = await fetch(base + path, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error('ROUTING_UNAVAILABLE');
      const result = (await response.json()) as Record<string, unknown>;
      if (result.code !== 'Ok') throw new Error('ROUTE_NOT_FOUND');
      return result;
    });
    this.tail = work.catch(() => undefined);
    return work;
  }
  async matrix(points: Pick<RoutePoint, 'latitude' | 'longitude'>[]): Promise<RoadMatrix> {
    const coordinates = points.map((p) => `${p.longitude},${p.latitude}`).join(';');
    const data = await this.request(`/table/v1/driving/${coordinates}?annotations=duration,distance`);
    checkRoadAccess(points, data.sources);
    const matrix = { durations: data.durations, distances: data.distances } as RoadMatrix;
    for (const table of [matrix.durations, matrix.distances])
      if (
        !Array.isArray(table) ||
        table.length !== points.length ||
        table.some(
          (row) => !Array.isArray(row) || row.length !== points.length || row.some((v) => v !== null && (!Number.isFinite(v) || v < 0)),
        )
      )
        throw new Error('ROUTING_UNAVAILABLE');
    return matrix;
  }
  async route(points: Pick<RoutePoint, 'latitude' | 'longitude'>[]) {
    const coordinates = points.map((p) => `${p.longitude},${p.latitude}`).join(';');
    const data = await this.request(`/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=true`);
    checkRoadAccess(points, data.waypoints);
    const route = (data.routes as Array<Record<string, unknown>>)?.[0];
    if (!route?.geometry || !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) throw new Error('ROUTE_NOT_FOUND');
    return {
      provider: 'OSRM',
      geometry: route.geometry,
      distance_m: route.distance,
      duration_s: route.duration,
      legs: route.legs,
      attribution: '© OpenStreetMap contributors · OSRM',
    };
  }
}
