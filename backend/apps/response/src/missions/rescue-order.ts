import type { RoadMatrix, RoutePoint, RouteResult } from './route-optimizer';

// All times in seconds except persisted Unix milliseconds. These are demo
// planning assumptions, never time limits for responders at a scene.
function seconds(key: string, fallback: number) {
  const raw = process.env[key];
  return raw && /^\d+$/.test(raw) && Number(raw) <= 86400 ? Number(raw) : fallback;
}
function rank(p: RoutePoint) {
  if (p.priority === 'P1') return 0;
  if (p.reporter_declared_danger) return 1;
  if (p.priority === 'P2') return 2;
  return p.priority === 'P3' ? 3 : 4;
}
const band = (p: RoutePoint) => Math.ceil(rank(p) / 2);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const tenth = (x: number) => Math.round(x * 10) / 10;
function compare(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

export type RescueWindow = { direct_ms: number; due_ms: number; preview_travel_ms?: number; accepted_ms?: number };
export function withWindow(p: RoutePoint, travel: number, now: number): RoutePoint {
  const allowance = [0, dangerAllowance(p), seconds('C48_RESCUE_P2_S', 300),
    seconds('C48_RESCUE_P3_S', 600), seconds('C48_RESCUE_P4_S', 900)][rank(p)]!;
  const direct = p.rescue_window?.direct_ms ?? now + Math.round(travel * 1000);
  const due = Math.min(p.rescue_window?.due_ms ?? Infinity, direct + allowance * 1000);
  return { ...p, rescue_window: { ...(p.rescue_window ?? { preview_travel_ms: direct - now }), direct_ms: direct, due_ms: due } };
}

// Compare within each operational band before considering the next one.
// The oldest call affects the maximum wait even when no deadline is missed.
function score(stops: RoutePoint[], drive: number[], now: number, service: number) {
  const metrics: number[] = [];
  for (const group of [0, 1, 2]) {
    const dangerLate: number[] = [];
    const late: number[] = [], waits: number[] = [], protectedTimes: number[] = [];
    stops.forEach((p, i) => {
      if (band(p) !== group) return;
      const arrival = now + Math.round((drive[i]! + i * service) * 1000);
      late.push(Math.max(0, arrival - (p.rescue_window?.due_ms ?? Infinity)));
      if (rank(p) === 1) dangerLate.push(late.at(-1)!);
      waits.push(arrival - (p.received_ms ?? now));
      if (rank(p) % 2) protectedTimes.push(arrival);
    });
    metrics.push(Math.max(0,...dangerLate), Math.max(0,...late), sum(late), Math.max(0,...waits), sum(waits), sum(protectedTimes));
  }
  return metrics;
}

// Compare the entire run of early stops to one direct leg, never reset the
// detour test after each insertion. One tick covers OSRM rounding.
function onWay(stops: RoutePoint[], drive: number[], direct: (from: number, to: number) => number | null | undefined) {
  for (let i = 0; i < stops.length; i++) {
    const r = rank(stops[i]!);
    if (r !== 1 && r !== 3) continue;
    let prev = i - 1;
    while (prev >= 0 && rank(stops[prev]!) === r + 1) prev--;
    if (prev === i - 1) continue;
    const leg = direct(prev, i);
    if (leg == null || !Number.isFinite(leg) || leg < 0 ||
        tenth(drive[i]! - (drive[prev] ?? 0) - leg) > 0.1) return false;
  }
  return true;
}

type Path = { order: number[]; stops: RoutePoint[]; drive: number[]; metres: number; key: string; metrics: number[] };

export function rescueOrder(points: RoutePoint[], matrix: RoadMatrix, allowOnWay = true, now = Date.now()): RouteResult {
  const service = seconds('C48_RESCUE_STOP_S',120);
  const paths: Path[] = [];
  function visit(order: number[], rest: number[], drive: number[], metres: number) {
    if (!rest.length) {
      const stops = order.map((i, pos) => {
        const direct = matrix.durations[0]?.[i + 1];
        return withWindow(points[i]!, direct != null && Number.isFinite(direct) && direct >= 0 ? direct : drive[pos]!, now);
      });
      if (!onWay(stops, drive, (from,to) => matrix.durations[from < 0 ? 0 : order[from]! + 1]?.[order[to]! + 1])) return;
      const metrics = [...score(stops, drive, now, service), drive.at(-1)!, metres];
      paths.push({ order, stops, drive, metres, metrics, key: stops.map(p => p.id).join(',') });
      return;
    }
    const group = Math.min(...rest.map(i => band(points[i]!)));
    const from = order.length ? order.at(-1)! + 1 : 0;
    for (const i of rest) {
      if (band(points[i]!) !== group) continue;
      const t = matrix.durations[from]?.[i + 1], d = matrix.distances[from]?.[i + 1];
      if (t == null || d == null || !Number.isFinite(t) || !Number.isFinite(d) || t < 0 || d < 0) continue;
      visit([...order,i], rest.filter(j => j !== i), [...drive,tenth((drive.at(-1) ?? 0) + t)], metres + d);
    }
  }
  visit([], points.map((_,i) => i), [], 0);
  paths.sort((a,b) => compare(a.metrics,b.metrics) || a.key.localeCompare(b.key));
  const baseline = paths.find(p => p.stops.every((s,i) => i === 0 || rank(s) >= rank(p.stops[i-1]!)));
  if (!baseline) throw new Error('ROUTE_NOT_FOUND');
  const chosen = allowOnWay ? paths[0]! : baseline;
  return {
    ...(chosen !== baseline ? { baseline: baseline.stops } : {}), rescueStops: chosen.stops,
    order: chosen.order, duration_s: chosen.drive.at(-1)!, distance_m: chosen.metres,
    wait: sum(chosen.drive), missing: 0, key: chosen.key,
    p1_arrival_s: rank(chosen.stops[0]!) === 0 ? chosen.drive[0]! : 0,
  };
}

function driveTimes(legs: unknown, count: number) {
  if (!Array.isArray(legs) || legs.length !== count || legs.some(l => !Number.isFinite(l?.duration) || l.duration < 0)) return;
  let t = 0;
  return legs.map(l => (t = tenth(t + l.duration)));
}

export function arrivalForecast(stops: RoutePoint[], legs: unknown, now = Date.now()) {
  const drive = driveTimes(legs, stops.length);
  const service = seconds('C48_RESCUE_STOP_S',120);
  if (!drive) return stops;
  return stops.map((p,i) => {
    if (!p.rescue_window) return p;
    const eta = now + Math.round((drive[i]! + i * service) * 1000);
    return { ...p, arrival_ms: eta };
  });
}

function roadImproves(base: RoutePoint[], next: RoutePoint[], before: unknown, after: unknown) {
  const a = driveTimes(before,base.length), b = driveTimes(after,next.length);
  if (!a || !b) return false;
  const now = Date.now(), service = seconds('C48_RESCUE_STOP_S',120);
  // Full-route turn restrictions may invalidate a Table shortcut.
  for (let i = 0; i < next.length; i++) {
    const stop = next[i]!;
    if (rank(stop) % 2 === 0 && rank(stop) !== 0) continue;
    const j = base.findIndex(s => s.id === stop.id);
    if (j < 0 || tenth(b[i]! - a[j]!) > 0.1) return false;
  }
  return compare(score(next,b,now,service),score(base,a,now,service)) < 0;
}

export async function checkedRoad<T extends { legs: unknown }>(
  stops: RoutePoint[], baseline: RoutePoint[] | undefined, fetchRoute: (points: RoutePoint[]) => Promise<T>,
) {
  if (!baseline) return { chosen: stops, road: await fetchRoute(stops) };
  const direct = await fetchRoute(baseline);
  try {
    const road = await fetchRoute(stops);
    if (roadImproves(baseline, stops, direct.legs, road.legs)) return { chosen: stops, road };
  } catch (error) {
    if (!(error instanceof Error) || !['ROUTE_NOT_FOUND','ROUTE_POINT_UNREACHABLE','ROUTING_UNAVAILABLE'].includes(error.message)) throw error;
  }
  return { chosen: baseline, road: direct };
}

function dangerAllowance(p: RoutePoint) {
  return p.priority === 'P3' || p.priority === 'P4'
    ? seconds('C48_RESCUE_DANGER_P34_S', 300)
    : seconds('C48_RESCUE_DANGER_S', 180);
}

// Only fresh previews move. A reassigned SOS may already have an earlier
// accepted window in the same work cycle. Legacy windows stay fixed too.
export function acceptRescueStops(stops: RoutePoint[], legs: unknown, accepted: number) {
  const anchored = stops.map(p => {
    const travel = p.rescue_window?.preview_travel_ms;
    if (travel == null) return p;
    const { direct_ms, due_ms } = withWindow({ ...p, rescue_window: null }, travel / 1000, accepted).rescue_window!;
    return { ...p, rescue_window: { accepted_ms: accepted, direct_ms, due_ms } };
  });
  return arrivalForecast(anchored, legs, accepted);
}
