import { jest } from '@jest/globals';
import type { IdempotentCommand } from '@c48/technical/idempotency/idempotency';
import { MissionRoutingService } from '../src/missions/mission-routing.service';
import { MissionsQueriesService } from '../src/missions/missions-queries.service';

it('checks Logistics under the mission lock and refuses to cancel with a READY slip', async () => {
  let missionLocked = false;
  const query = jest.fn(async (sql: string) => {
    if (sql.startsWith('SELECT r.campaign_id')) return [{ campaign_id: 'campaign' }];
    if (sql.includes('FROM mission_stop')) return [{ request_id: 'sos' }];
    if (sql.includes('FROM mission WHERE') && sql.includes('FOR UPDATE')) {
      missionLocked = true;
      return [{ is_routed: true, version: 2, status: 'ACCEPTED', route_plan: { supply_plan: {} } }];
    }
    return [];
  });
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    expect(missionLocked).toBe(true);
    return { ok: true, json: async () => ({ open_request: true, ready: false, unsettled: false, targets: [] }) } as Response;
  });
  try {
    const sessions = { require: async () => ({ userId: 'coordinator',
      grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }] }), serviceToken: async () => 'token' };
    const idempotency = { execute: async (_source: unknown, input: IdempotentCommand<unknown>) => input.execute({ query } as never) };
    const service = new MissionRoutingService({} as never, sessions as never, idempotency as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    jest.spyOn(service, 'route').mockResolvedValue({ route: { supply_plan: {} } } as never);
    await expect(service.action('mission', { action: 'CANCEL', expected_version: 2, note: 'Dừng nhiệm vụ' },
      'key', {} as never)).rejects.toMatchObject({ code: 'ROUTE_PICKUP_REQUIRED' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(query.mock.calls.some(([sql]) => sql.startsWith('UPDATE mission'))).toBe(false);
  } finally {
    fetch.mockRestore();
  }
});

it('fails the hand-over precheck when a concurrent transition already holds the mission lock', async () => {
  const query = jest.fn(async (sql: string) => {
    expect(sql).toContain('FOR SHARE OF m NOWAIT');
    throw Object.assign(new Error('row locked'), { code: '55P03' });
  });
  const service = new MissionsQueriesService({ query } as never, {} as never, {} as never);
  await expect(service.internal('mission', undefined, true)).rejects.toMatchObject({ code: 'LOCK_TIMEOUT', status: 503 });
});
