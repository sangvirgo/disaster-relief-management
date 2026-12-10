import { jest } from '@jest/globals';
import { MissionRoutingService, returnedRows } from '../src/missions/mission-routing.service';

describe('durable route jobs', () => {
  const draft = {
    id: 'draft',
    owner_user_id: 'owner',
    campaign_id: 'campaign',
    anchor_request_id: 'sos',
    attempts: 1,
    input: {
      origin: { latitude: 10.77, longitude: 106.7 },
      requests: [{ id: 'sos', kind: 'SOS', priority: 'P1', latitude: 10.78, longitude: 106.71, needs_relief_supplies: false }],
    },
  };
  it('handles PostgreSQL UPDATE tuple results without leaving the claimed job stuck', async () => {
    const calls: string[] = [];
    const query = jest.fn(async (sql: string) => {
      calls.push(sql);
      if (sql.includes("status='COMPUTING',claim_token")) return [[draft], 1];
      if (sql.includes("status='READY'")) return [[{ id: 'draft', version: 2 }], 1];
      return [];
    });
    const db = { query, transaction: async (fn: (m: { query: typeof query }) => Promise<unknown>) => fn({ query }) };
    const router = {
      matrix: jest.fn(async () => ({
        durations: [
          [0, 10],
          [10, 0],
        ],
        distances: [
          [0, 100],
          [100, 0],
        ],
      })),
      route: jest.fn(async () => ({
        provider: 'OSRM',
        geometry: {
          type: 'LineString',
          coordinates: [
            [106.7, 10.77],
            [106.71, 10.78],
          ],
        },
      })),
    };
    const service = new MissionRoutingService(
      db as never,
      {} as never,
      {} as never,
      router as never,
      {} as never,
      {} as never,
      {} as never,
      {tick:async()=>false} as never,
      {} as never,
    );
    await service.tick();
    expect(router.route).toHaveBeenCalledTimes(1);
    expect(calls.some((sql) => sql.includes('MISSION_ROUTE_READY'))).toBe(true);
    const ready = query.mock.calls.find(([sql]) => sql.includes("status='READY'"));
    expect(ready).toBeDefined();
  });
  it('queues a transient NoRoute result for another attempt before notifying the owner', async () => {
    const calls: string[] = [];
    const query = jest.fn(async (sql: string) => {
      calls.push(sql);
      if (sql.includes("status='COMPUTING',claim_token")) return [[draft], 1];
      if (sql.includes('RETURNING status,version')) return [[{ status: 'QUEUED', version: 2 }], 1];
      return [];
    });
    const db = { query, transaction: async (fn: (m: { query: typeof query }) => Promise<unknown>) => fn({ query }) };
    const router = { matrix: jest.fn(async () => { throw new Error('ROUTE_NOT_FOUND'); }) };
    const service = new MissionRoutingService(db as never, {} as never, {} as never, router as never,
      {} as never, {} as never, {} as never, { tick: async () => false } as never, {} as never);
    await service.tick();
    expect(calls.some((sql) => sql.includes("$3 IN ('ROUTING_UNAVAILABLE','ROUTE_NOT_FOUND')"))).toBe(true);
    expect(calls.some((sql) => sql.includes('MISSION_ROUTE_FAILED'))).toBe(false);
  });
  it('records a failed result and owner notice after route attempts are exhausted', async () => {
    const calls: string[] = [];
    const query = jest.fn(async (sql: string) => {
      calls.push(sql);
      if (sql.includes("status='COMPUTING',claim_token")) return [[{ ...draft, attempts: 3 }], 1];
      if (sql.includes('RETURNING status,version')) return [[{ status: 'FAILED', version: 2 }], 1];
      return [];
    });
    const db = { query, transaction: async (fn: (m: { query: typeof query }) => Promise<unknown>) => fn({ query }) };
    const router = {
      matrix: jest.fn(async () => {
        throw new Error('ROUTE_NOT_FOUND');
      }),
    };
    const service = new MissionRoutingService(
      db as never,
      {} as never,
      {} as never,
      router as never,
      {} as never,
      {} as never,
      {} as never,
      {tick:async()=>false} as never,
      {} as never,
    );
    await service.tick();
    expect(calls.some((sql) => sql.includes('MISSION_ROUTE_FAILED'))).toBe(true);
    expect(calls.some((sql) => sql.includes("status='READY'"))).toBe(false);
  });
  it('normalizes empty and populated SELECT/UPDATE results', () => {
    expect(returnedRows([[{ id: 'a' }], 1])).toEqual([{ id: 'a' }]);
    expect(returnedRows([[], 0])).toEqual([]);
    expect(returnedRows([{ id: 'a' }])).toEqual([{ id: 'a' }]);
  });
});
