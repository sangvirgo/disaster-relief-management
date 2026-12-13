import { groupDiameterM, optimizeRoute, type RoutePoint, type RoadMatrix } from '../src/missions/route-optimizer';

const point = (id: string, priority = 'P2', extra: Partial<RoutePoint> = {}): RoutePoint => ({
  id,
  priority,
  kind: 'SOS',
  latitude: 10.77,
  longitude: 106.7,
  ...extra,
});
function matrix(values: (number | null)[][]): RoadMatrix {
  return { durations: values, distances: values.map((row) => row.map((v) => (v === null ? null : v * 10))) };
}

describe('bounded, priority-aware road routing', () => {
  it('uses maximum pairwise distance rather than accepting a transitive chain', () => {
    const points = [0, 0.015, 0.03].map((offset, i) => point(String(i), 'P2', { latitude: 10.77 + offset }));
    expect(groupDiameterM(points.slice(0, 2))).toBeLessThan(2000);
    expect(groupDiameterM(points.slice(1))).toBeLessThan(2000);
    expect(groupDiameterM(points)).toBeGreaterThan(3000);
  });
  it('puts a distant P1 before a nearer lower-priority SOS', () => {
    const result = optimizeRoute(
      [point('a'), point('b', 'P1')],
      matrix([
        [0, 1, 10],
        [1, 0, 1],
        [10, 2, 0],
      ]),
    );
    expect(result.order).toEqual([1, 0]);
    expect(result.p1_arrival_s).toBe(10);
  });
  it('preserves directed costs and finds the best remaining order', () => {
    const result = optimizeRoute(
      [point('a'), point('b'), point('c')],
      matrix([
        [0, 1, 2, 10],
        [1, 0, 100, 2],
        [1, 1, 0, 50],
        [1, 50, 50, 0],
      ]),
    );
    expect(result.order).toEqual([1, 0, 2]);
    expect(result.duration_s).toBe(5);
  });
  it('may visit a non-supply SOS before the warehouse and dependent SOS', () => {
    const result = optimizeRoute(
      [point('a'), point('b', 'P3', { needsPickup: true }), point('w', 'P4', { kind: 'WAREHOUSE' })],
      matrix([
        [0, 1, 1, 20],
        [1, 0, 1, 1],
        [1, 1, 0, 1],
        [1, 10, 1, 0],
      ]),
    );
    expect(result.order).toEqual([0, 2, 1]);
  });
  it('allows pickup before a P1 only to satisfy its supply dependency', () => {
    const result = optimizeRoute(
      [point('p', 'P1', { needsPickup: true }), point('n'), point('w', 'P4', { kind: 'WAREHOUSE' })],
      matrix([
        [0, 1, 1, 2],
        [1, 0, 1, 2],
        [1, 1, 0, 1],
        [1, 1, 1, 0],
      ]),
    );
    expect(result.order).toEqual([2, 0, 1]);
  });
  it('reaches a P1 without a pickup dependency before the warehouse', () => {
    const result = optimizeRoute(
      [point('p', 'P1'), point('n', 'P2', { needsPickup: true }), point('w', 'P4', { kind: 'WAREHOUSE' })],
      matrix([
        [0, 20, 20, 1],
        [1, 0, 1, 1],
        [1, 1, 0, 1],
        [1, 1, 1, 0],
      ]),
    );
    expect(result.order).toEqual([0, 2, 1]);
  });
  it('rejects a missing pickup point, too many SOS and unreachable routes', () => {
    expect(() =>
      optimizeRoute(
        [point('a', 'P2', { needsPickup: true })],
        matrix([
          [0, 1],
          [1, 0],
        ]),
      ),
    ).toThrow('ROUTE_GROUP_INVALID');
    expect(() =>
      optimizeRoute(
        Array.from({ length: 6 }, (_, i) => point(String(i))),
        matrix([]),
      ),
    ).toThrow('ROUTE_GROUP_INVALID');
    expect(() =>
      optimizeRoute(
        [point('a')],
        matrix([
          [0, null],
          [null, 0],
        ]),
      ),
    ).toThrow('ROUTE_NOT_FOUND');
  });
  it('rejects an excessive directed pair distance and respects the total road bound', () => {
    const points = [point('a'), point('b')];
    expect(optimizeRoute(points, matrix([
      [0, 1, 1],
      [1, 0, 727],
      [1, 1500, 0],
    ])).order).toEqual([0, 1]);
    expect(() =>
      optimizeRoute(
        points,
        matrix([
          [0, 1, 1],
          [1, 0, 727],
          [1, 1501, 0],
        ]),
      ),
    ).toThrow('ROUTE_GROUP_TOO_WIDE');
    expect(() =>
      optimizeRoute(
        [point('a')],
        matrix([
          [0, 100],
          [100, 0],
        ]),
        500,
      ),
    ).toThrow('ROUTE_NOT_FOUND');
  });
});
