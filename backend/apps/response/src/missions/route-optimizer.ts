export type RoutePoint = {
  id: string;
  latitude: number;
  longitude: number;
  kind: 'SOS' | 'WAREHOUSE';
  priority?: string | null;
  needsPickup?: boolean;
  needs_rescue?: boolean;
  people_affected?: number | undefined;
  reporter_declared_danger?: boolean;
  deferred_supply?: boolean;
  delivery_only?: boolean;
  coverage?: number;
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
export function optimizeRoute(points: RoutePoint[], matrix: RoadMatrix, maxRouteM = 50_000, maxPairRoadM = 15_000) {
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
  let best: RouteResult | undefined;
  const warehouse = points.findIndex(p => p.kind === 'WAREHOUSE');
  const urgent = (p: RoutePoint) => p.kind === 'SOS' && p.needs_rescue !== false &&
    (p.priority === 'P1' || p.reporter_declared_danger === true);
  function walk(order: number[], remaining: number[], duration: number, distance: number,
    urgentWait: number, wait: number, missing: number, pickup: boolean) {
    const sos = remaining.filter(i => points[i]!.kind === 'SOS');
    if (!sos.length) {
      const key = order.map(i => points[i]!.id).join(',');
      const result = { order, duration_s: duration, distance_m: distance, p1_arrival_s: urgentWait,
        wait, missing, key };
      if (!best || compareRoutes(result, best) < 0) best = result;
      return;
    }
    const emergency = sos.some(i => urgent(points[i]!));
    const canCollect = sos.some(i => points[i]!.needsPickup);
    for (const index of remaining) {
      const point = points[index]!;
      const depot = point.kind === 'WAREHOUSE';
      if (depot && (!canCollect || (emergency && !sos.some(i => urgent(points[i]!) && points[i]!.needsPickup)))) continue;
      if (!depot && emergency && !urgent(point)) continue;
      if (point.needsPickup && !pickup) continue;
      const from = order.length ? order[order.length - 1]! + 1 : 0;
      const travel = matrix.durations[from]?.[index + 1];
      const metres = matrix.distances[from]?.[index + 1];
      if (travel == null || metres == null || !Number.isFinite(travel) || !Number.isFinite(metres) ||
        travel < 0 || metres < 0 || distance + metres > maxRouteM) continue;
      const arrival = duration + travel;
      const weight = ({ P1: 8, P2: 4, P3: 2, P4: 1 }[point.priority ?? ''] ?? 1)
        * Math.sqrt(Math.max(1, point.people_affected ?? 1));
      const rescue = point.needs_rescue !== false;
      const goods = point.needsPickup || point.deferred_supply;
      const gap = goods ? (pickup && !point.deferred_supply ? 1 - (point.coverage ?? 1) : 1) : 0;
      // The 15 min penalty is a planning parameter, never a promised delivery time.
      const cost = arrival * ((rescue ? 3 : 0) + (goods || !rescue ? 1 : 0)) + gap * 900;
      walk([...order, index], remaining.filter(i => i !== index), arrival, distance + metres,
        urgentWait + (urgent(point) ? Math.round(arrival * 10) / 10 : 0),
        wait + (depot ? 0 : cost * weight), missing + gap, pickup || depot);
    }
  }
  if (points.length === 1 && warehouse === 0) throw new Error('ROUTE_GROUP_INVALID');
  walk([], points.map((_, i) => i), 0, 0, 0, 0, 0, false);
  if (!best) throw new Error('ROUTE_NOT_FOUND');
  return best as RouteResult;
}

export type RouteResult = {
  order: number[]; duration_s: number; distance_m: number; p1_arrival_s: number;
  wait: number; missing: number; key: string;
};

export function compareRoutes(a: RouteResult, b: RouteResult) {
  return a.p1_arrival_s - b.p1_arrival_s || a.wait - b.wait || a.missing - b.missing ||
    a.duration_s - b.duration_s || a.distance_m - b.distance_m || a.key.localeCompare(b.key);
}
