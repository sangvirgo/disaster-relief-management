import { jest } from '@jest/globals';
import type { IdempotentCommand } from '@c48/technical/idempotency/idempotency';
import { MissionRoutingService } from '../src/missions/mission-routing.service';
import { MissionsQueriesService } from '../src/missions/missions-queries.service';

it('notifies the offering coordinator once and releases every SOS when a team declines a route', async () => {
  const query = jest.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.startsWith('SELECT r.campaign_id')) return [{ campaign_id: 'campaign' }];
    if (sql.includes('FROM mission_stop')) return [{ request_id: 'sos-a' }, { request_id: 'sos-b' }];
    if (sql.includes('FROM mission WHERE') && sql.includes('FOR UPDATE')) return [{
      is_routed: true, version: 1, status: 'OFFERED', coordinator_user_id: 'coordinator', request_id: 'sos-b',
    }];
    if (sql.startsWith('SELECT status,work_cycle')) return [{ status: 'DISPATCHED', work_cycle: 1 }];
    if (sql.startsWith('UPDATE mission SET status')) return [[{ id: 'mission', status: 'DECLINED', version: 2 }], 1];
    return [];
  });
  const sessions = { require: async () => ({ userId: 'other-coordinator',
    grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }] }) };
  const idempotency = { execute: async (_source: unknown, input: IdempotentCommand<unknown>) => input.execute({ query } as never) };
  const service = new MissionRoutingService({} as never, sessions as never, idempotency as never,
    {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  jest.spyOn(service, 'route').mockResolvedValue({} as never);
  const note = 'Đội chưa thể triển khai.';
  await expect(service.action('mission', { action: 'DECLINE', expected_version: 1, note, recorded_basis: 'PHONE', reported_by: 'Trưởng đội' },
    'key', {} as never)).resolves.toMatchObject({ value: { status: 'DECLINED' } });
  expect(query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO notice'))).toEqual([
    [expect.stringContaining("'MISSION_DECLINED'"), ['coordinator', 'mission', 2, 'sos-b']],
  ]);
  expect(query.mock.calls).toContainEqual([expect.stringContaining("UPDATE mission_stop SET status='CANCELLED'"), ['mission']]);
  expect(query.mock.calls).toContainEqual([expect.stringContaining('INSERT INTO mission_event'), expect.arrayContaining(['DECLINED', note])]);
  for (const requestId of ['sos-a', 'sos-b']) {
    expect(query.mock.calls).toContainEqual([expect.stringContaining('UPDATE assistance_request SET status='), [requestId, 'TRIAGED']]);
  }
});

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
