import { jest } from '@jest/globals';
import type { IdempotentCommand } from '@c48/technical/idempotency/idempotency';
import { SupplyRequestsService } from '../src/supply-requests/supply-requests.service';
import { SupplyReturnsService } from '../src/supply-requests/supply-returns.service';

const command = { idempotencyKey: 'key' } as never;
const slip = { id: 'slip', mission_id: 'mission', campaign_id: 'campaign', warehouse_id: 'warehouse', status: 'READY',
  version: 1, pickup_code: '123456', expires_at: new Date(Date.now() + 60_000) };
const returned = { id: 'return', supply_request_id: 'slip', request_id: 'sos', requested_by: 'coordinator',
  status: 'REQUESTED', version: 1, requested_at: new Date() };
const line = { commitment_id: 'commitment', need_id: 'need', cycle_id: 'cycle', balance_id: 'balance',
  warehouse_id: 'warehouse', item_id: 'water', scale: 0, issued: '5', delivered: '0', returned: '0' };

function idempotency(query: unknown) {
  return { execute: async (_source: unknown, input: IdempotentCommand<Record<string, unknown>>) =>
    input.execute({ query } as never) } as never;
}

function session(role: string, userId: string) {
  return { require: async () => ({ userId, grants: [{ role_code: role, scope_type: 'SYSTEM', campaign_id: null }] }) } as never;
}

it.each([
  { status: 'CANCELLED', blocked_pickup_request_ids: [] },
  { status: 'ACCEPTED', blocked_pickup_request_ids: ['sos'] },
])('rejects pickup from a terminal mission or cancelled target (%j)', async (mission) => {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('FROM supply_request s JOIN warehouse')) return [slip];
    if (sql.includes('FROM supply_request_line')) return [{ request_id: 'sos', commitment_id: 'commitment' }];
    if (sql.includes('FOR UPDATE')) return [];
    throw new Error(sql);
  });
  const getMission = jest.fn(async () => mission);
  const service = new SupplyRequestsService({ query } as never, idempotency(query), session('OPERATIONS_MANAGER', 'ops'),
    { getMission } as never, {} as never);
  await expect(service.handOver('slip', { expected_version: 1, pickup_code: '123456' }, command))
    .rejects.toMatchObject({ status: 409 });
  expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO stock_movement'))).toBe(false);
});

it('rechecks the mission after locking supply creation against a concurrent cancellation', async () => {
  const query = jest.fn(async (sql: string) => {
    expect(sql).toContain('pg_advisory_xact_lock');
    return [];
  });
  const getMission = jest.fn(async (_id: string, _target?: string, forPickup?: boolean) => {
    if (forPickup) expect(query).toHaveBeenCalledTimes(1);
    return { id: 'mission', status: forPickup ? 'CANCELLED' : 'ACCEPTED', request_id: 'sos',
      work_cycle: 1, leader_user_ids: [], blocked_pickup_request_ids: [] };
  });
  const service = new SupplyRequestsService({ query } as never, idempotency(query), session('COORDINATOR', 'coordinator'),
    { getMission } as never, { admit: async () => ({ request_id: 'sos', work_cycle: 1 }) } as never);
  await expect(service.create({ mission_id: 'mission', lines: [{ item_id: 'water', quantity: '1' }] }, command))
    .rejects.toMatchObject({ code: 'SUPPLY_MISSION_NOT_ACTIVE' });
  expect(getMission).toHaveBeenLastCalledWith('mission', undefined, true);
  expect(query).toHaveBeenCalledTimes(1);
});

it.each([
  { is_routed: true, status: 'ACCEPTED', stop_status: 'CANCELLED' },
  { is_routed: true, status: 'CANCELLED', stop_status: 'CANCELLED' },
  { is_routed: true, status: 'PARTIALLY_COMPLETED', stop_status: 'CANCELLED' },
  { is_routed: false, status: 'FAILED' },
])('lets the team request a return for %j', async (mission) => {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('FROM supply_request s JOIN warehouse')) return [{ ...slip, status: 'HANDED_OVER' }];
    if (sql.includes('SELECT delivered_at')) return [{ delivered_at: null }];
    if (sql.includes('AS outstanding')) return [{ outstanding: '5' }];
    if (sql.includes('INSERT INTO supply_return')) return [returned];
    return [];
  });
  const service = new SupplyReturnsService({ query } as never, idempotency(query), session('COORDINATOR', 'coordinator'),
    { getMission: async () => ({ ...mission, leader_user_ids: [] }) } as never);
  await expect(service.requestReturn('slip', { expected_version: 1, request_id: 'sos', reason: 'Hàng chưa được giao cho người dân.' }, command))
    .resolves.toMatchObject({ status: 201, value: { status: 'REQUESTED' } });
  expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO stock_movement'))).toBe(false);
});

it.each(['OPEN', 'FROZEN'])('credits a return in a %s cycle once and requires a different warehouse reviewer', async (cycleState) => {
  let row = returned;
  const query = jest.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM supply_request s JOIN warehouse')) return [{ ...slip, status: 'HANDED_OVER' }];
    if (sql.includes('SELECT * FROM supply_return')) return [row];
    if (sql.includes('SELECT delivered_at')) return [{ delivered_at: null }];
    if (sql.includes('FROM supply_request_line')) return [line];
    if (sql.includes('SELECT state FROM fulfillment_cycle')) return [{ state: cycleState }];
    if (sql.includes('FROM commitment')) return [line];
    if (sql.includes('UPDATE supply_return')) {
      row = { ...row, status: 'CONFIRMED', version: 2 };
      return [[row], 1];
    }
    return [];
  });
  const service = (user: string) => new SupplyReturnsService({ query } as never, idempotency(query),
    session('OPERATIONS_MANAGER', user), {} as never);
  await expect(service('coordinator').confirm('return', { expected_version: 1 }, command))
    .rejects.toMatchObject({ code: 'SELF_REVIEW_FORBIDDEN', status: 403 });
  await expect(service('ops').confirm('return', { expected_version: 1 }, command))
    .resolves.toMatchObject({ status: 200, value: { status: 'CONFIRMED' } });
  await expect(service('ops').confirm('return', { expected_version: 2 }, command))
    .rejects.toMatchObject({ code: 'STATE_TRANSITION_INVALID' });
  const movements = query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO stock_movement'));
  expect(movements).toHaveLength(1);
  expect(movements[0][1]).toEqual(['balance', '5', 'commitment', 'return', 'SUPPLY_RETURN:return:commitment', 'ops']);
});
