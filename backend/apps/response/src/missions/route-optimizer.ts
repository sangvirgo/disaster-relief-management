export type RoutePoint = {
  id: string;
  latitude: number;
  longitude: number;
  kind: 'SOS' | 'WAREHOUSE';
  priority?: string | null;
  needsPickup?: boolean;
};
export type RoadMatrix = { durations: (number | null)[][]; distances: (number | null)[][] };

export function geodesicM(a: Pick<RoutePoint, 'latitude' | 'longitude'>, b: Pick<RoutePoint, 'latitude' | 'longitude'>): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Complete-link constraint: no transitive chain can stretch a group beyond its diameter. */
export function groupDiameterM(points: Pick<RoutePoint, 'latitude' | 'longitude'>[]): number {
  let diameter = 0;
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) {
      diameter = Math.max(diameter, geodesicM(points[i]!, points[j]!));
    }
  return diameter;
}

/** Matrix index 0 is the actual team origin; stops are indices 1..n. Never symmetrize one-way roads. */
export function optimizeRoute(points: RoutePoint[], matrix: RoadMatrix, maxRouteM = 50_000, maxPairRoadM = 6_000) {
  if (
    points.filter((p) => p.kind === 'SOS').length > 5 ||
    points.filter((p) => p.kind === 'WAREHOUSE').length > 1 ||
    points.length > 6 ||
    !points.length ||
    (points.some((p) => p.needsPickup) && !points.some((p) => p.kind === 'WAREHOUSE'))
  )
    throw new Error('ROUTE_GROUP_INVALID');
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) {
      if (points[i]!.kind !== 'SOS' || points[j]!.kind !== 'SOS') continue;
      const forward = matrix.distances[i + 1]?.[j + 1];
      const backward = matrix.distances[j + 1]?.[i + 1];
      if (forward == null || backward == null || Math.max(forward, backward) > maxPairRoadM) throw new Error('ROUTE_GROUP_TOO_WIDE');
    }
  let best: { order: number[]; duration_s: number; distance_m: number; p1_arrival_s: number; key: string } | null = null;
  function walk(order: number[], remaining: number[], duration: number, distance: number, p1Arrival: number, pickup: boolean) {
    if (!remaining.length) {
      const key = order.map((i) => points[i]!.id).join(',');
      if (
        !best ||
        p1Arrival < best.p1_arrival_s ||
        (p1Arrival === best.p1_arrival_s && (duration < best.duration_s || (duration === best.duration_s && key < best.key)))
      )
        best = { order, duration_s: duration, distance_m: distance, p1_arrival_s: p1Arrival, key };
      return;
    }
    const hasP1 = remaining.some((i) => points[i]!.priority === 'P1');
    // A P1 that does not depend on this pickup is reached before the warehouse.
    const p1WithoutPickup = remaining.some((i) => points[i]!.priority === 'P1' && points[i]!.kind === 'SOS' && !points[i]!.needsPickup);
    for (const index of remaining) {
      const point = points[index]!;
      if (point.kind === 'WAREHOUSE' && p1WithoutPickup) continue;
      if (point.kind === 'SOS' && ((hasP1 && point.priority !== 'P1') || (point.needsPickup && !pickup))) continue;
      const from = order.length ? order[order.length - 1]! + 1 : 0;
      const travel = matrix.durations[from]?.[index + 1];
      const metres = matrix.distances[from]?.[index + 1];
      if (
        travel == null ||
        metres == null ||
        !Number.isFinite(travel) ||
        !Number.isFinite(metres) ||
        travel < 0 ||
        metres < 0 ||
        distance + metres > maxRouteM
      )
        continue;
      walk(
        [...order, index],
        remaining.filter((i) => i !== index),
        duration + travel,
        distance + metres,
        p1Arrival + (point.priority === 'P1' ? duration + travel : 0),
        pickup || point.kind === 'WAREHOUSE',
      );
    }
  }
  walk(
    [],
    points.map((_, i) => i),
    0,
    0,
    0,
    !points.some((p) => p.kind === 'WAREHOUSE'),
  );
  if (!best) throw new Error('ROUTE_NOT_FOUND');
  return best as { order: number[]; duration_s: number; distance_m: number; p1_arrival_s: number; key: string };
}
