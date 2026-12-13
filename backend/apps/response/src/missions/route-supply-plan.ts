import { compareRoutes, optimizeRoute, type RoadMatrix, type RoutePoint, type RouteResult } from './route-optimizer';

type Warehouse = { id: string; name: string; location: { latitude: number; longitude: number } };
type Candidate = Warehouse & { available: Record<string, string> };
type Target = { request_id: string; work_cycle: number; lines: { item_id: string; quantity: string }[] };
export type PickupPlan = { warehouse: Warehouse; targets: Target[] };
export type Inventory = PickupPlan & { candidates?: Candidate[] };
type RequestPoint = RoutePoint & { needs_relief_supplies: boolean; needs_rescue: boolean };
type Matrix = (points: RoutePoint[]) => Promise<RoadMatrix>;

export function selectStock(stock: Inventory | null, warehouseId: string, ids: string[]): PickupPlan | null {
  const found = stock?.candidates?.find(c => c.id === warehouseId) ??
    (stock?.warehouse.id === warehouseId ? stock.warehouse : null);
  if (!found || !stock) return null;
  const { id, name, location } = found;
  const targets = stock.targets.filter(t => ids.includes(t.request_id));
  return targets.length ? { warehouse: { id, name, location }, targets } : null;
}

export async function planVisits(requests: RequestPoint[], stock: Inventory | null, external: boolean, matrix: Matrix) {
  const mandatory = requests.filter(r => !external && !r.needs_rescue && r.needs_relief_supplies);
  const options = external ? [] : stock?.candidates ?? (stock ? [stock.warehouse] : []);
  const choices: (Warehouse & Partial<Pick<Candidate, 'available'>> | null)[] = [...options];
  if (!mandatory.length) choices.push(null);
  let best: { result: RouteResult; stops: RoutePoint[]; supplyPlan: PickupPlan | null } | undefined;
  // A single directed matrix serves all feasible warehouses. No candidate inventory leaves this function.
  const feasible = choices.filter(w => !w || mandatory.every(r => stock?.targets.some(t => t.request_id === r.id &&
    t.lines.some(line => !w.available || Number(w.available[line.item_id]) > 0))));
  if (!feasible.length) throw new Error('SUPPLY_NO_STOCK');
  const warehouses = feasible.flatMap(w => w ? [{ id: w.id, kind: 'WAREHOUSE' as const, ...w.location }] : []);
  let roads: RoadMatrix | undefined;
  if (requests.length + warehouses.length > 1) {
    try { roads = await matrix([...requests, ...warehouses]); }
    catch (error) {
      if (!(error instanceof Error) || error.message !== 'ROUTE_POINT_UNREACHABLE' || !warehouses.length) throw error;
      // An inaccessible warehouse must not invalidate every other candidate.
    }
  }
  for (const w of feasible) {
    const wi = warehouses.findIndex(p => p.id === w?.id);
    const indices = [0, ...requests.map((_, i) => i + 1), ...(w ? [requests.length + wi + 1] : [])];
    const subset = (table: RoadMatrix['durations']) => indices.map(i => indices.map(j => table[i]![j]!));
    const basePoints: RoutePoint[] = [...requests, ...(w ? [warehouses[wi]!] : [])];
    let table: RoadMatrix | null;
    try {
      table = roads ? { durations: subset(roads.durations), distances: subset(roads.distances) }
        : basePoints.length > 1 ? await matrix(basePoints) : null;
    } catch (error) {
      if (error instanceof Error && error.message === 'ROUTE_POINT_UNREACHABLE') continue;
      throw error;
    }
    const eligible = (stock?.targets ?? []).filter(t => w && t.lines.some(line =>
      !w.available || Number(w.available[line.item_id]) > 0));
    const optional = eligible.filter(t => requests.some(r => r.id === t.request_id && r.needs_rescue));
    for (let mask = 0; mask < (1 << optional.length); mask++) {
      const targets = eligible.filter(t => !optional.includes(t) || (mask & (1 << optional.indexOf(t))));
      if (w && !targets.length) continue;
      const totals = new Map<string, number>();
      for (const t of targets) for (const line of t.lines)
        totals.set(line.item_id, (totals.get(line.item_id) ?? 0) + Number(line.quantity));
      const points: RoutePoint[] = requests.map(r => {
        const selected = targets.find(t => t.request_id === r.id);
        const lines = selected?.lines ?? [];
        const coverage = !w?.available || !lines.length ? 1 : lines.reduce((sum, line) =>
          sum + Math.min(1, Number(w.available![line.item_id] ?? 0) / totals.get(line.item_id)!), 0) / lines.length;
        const deferred = !external && r.needs_relief_supplies && !selected &&
          (!stock || stock.targets.some(t => t.request_id === r.id));
        return { ...r, needsPickup: !!selected, coverage, deferred_supply: deferred };
      });
      if (w) points.push(warehouses[wi]!);
      let result: RouteResult;
      try {
        result = table ? optimizeRoute(points, table) :
          { order: [0], duration_s: 0, distance_m: 0, p1_arrival_s: 0, wait: 0, missing: 0, key: '' };
      } catch (error) {
        if (error instanceof Error && error.message === 'ROUTE_NOT_FOUND') continue;
        throw error;
      }
      // A goods-only visit must not select a token item from a nearby store when
      // another reachable store can fulfil the entire basket at equal urgent ETA.
      const short = points.some(p => p.needsPickup && !p.needs_rescue && p.coverage! < 1);
      const bestShort = best?.stops.some(p => p.needsPickup && !p.needs_rescue && p.coverage! < 1);
      if (best && (result.p1_arrival_s - best.result.p1_arrival_s ||
          Number(short) - Number(bestShort) || compareRoutes(result, best.result)) >= 0) continue;
      const stops = result.order.map(index => points[index]!);
      const supplyPlan = w ? selectStock(stock, w.id, targets.map(t => t.request_id)) : null;
      best = { result, stops, supplyPlan };
    }
  }
  if (!best) throw new Error('ROUTE_NOT_FOUND');
  return best;
}
