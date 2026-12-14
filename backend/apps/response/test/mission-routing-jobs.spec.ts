import { jest } from '@jest/globals';
import { MissionRoutingService, returnedRows } from '../src/missions/mission-routing.service';

describe('durable route jobs', () => {
  const draft = {
    id: 'draft',
    owner_user_id: 'owner',
    team_id: 'team',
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
      if (sql.includes("SET status='READY'")) return [[{ id: 'draft', version: 2 }], 1];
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
    expect(router.matrix).not.toHaveBeenCalled();
    expect(calls.some((sql) => sql.includes('MISSION_ROUTE_READY'))).toBe(true);
    const ready = query.mock.calls.find(([sql]) => sql.includes("SET status='READY'"));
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
    const router = { route: jest.fn(async () => { throw new Error('ROUTE_NOT_FOUND'); }) };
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
      route: jest.fn(async () => {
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
    expect(calls.some((sql) => sql.includes("SET status='READY'"))).toBe(false);
  });
  it('offers a saved automatic draft using the owner’s current grants without recalculating its route', async () => {
    const saved = { ...draft, version: 2, status: 'READY', input: { ...draft.input, auto_offer: true,
      requests: [...draft.input.requests, { ...draft.input.requests[0]!, id: 'second', priority: 'P2' }],
    } };
    const sessions = { requestCoordinatorGrants: jest.fn(async () => [
      { user_id: 'other', role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null },
      { user_id: 'owner', role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: 'campaign' },
    ]) };
    const load = jest.fn(async (sql: string) => {
      if (sql.includes('FROM mission_draft')) return [saved];
      throw new Error('Unexpected query');
    });
    const route = jest.fn();
    const execute = jest.fn(async () => ({ value: { id: 'mission' }, replay: true }));
    const teamCandidatesForSession = jest.fn(async () => ({ items: [{ team: { id: 'team' }, suggested: true }] }));
    const service = new MissionRoutingService(
      { query: load } as never, sessions as never, { execute } as never, { route } as never,
      { teamCandidatesForSession } as never,
      {} as never, {} as never, {} as never, {} as never,
    );
    await service.tick();
    expect(teamCandidatesForSession).toHaveBeenCalledWith('sos', expect.objectContaining({ userId: 'owner' }), { group_ids: ['second'] });
    expect(sessions.requestCoordinatorGrants).toHaveBeenCalledWith('campaign');
    expect(execute).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      command: 'response.draft.offer', key: 'draft', scopeKey: 'response.draft:draft:owner',
    }));
    expect(route).not.toHaveBeenCalled();
  });
  it('normalizes empty and populated SELECT/UPDATE results', () => {
    expect(returnedRows([[{ id: 'a' }], 1])).toEqual([{ id: 'a' }]);
    expect(returnedRows([[], 0])).toEqual([]);
    expect(returnedRows([{ id: 'a' }])).toEqual([{ id: 'a' }]);
  });
});
