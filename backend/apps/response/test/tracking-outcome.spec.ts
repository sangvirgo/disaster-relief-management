import { jest } from '@jest/globals';
import { AppError } from '@c48/technical/errors/errors';
import { ReporterAccessService } from '../src/tracking/reporter-access.service';
import { TrackingService } from '../src/tracking/tracking.service';

const requestId = '00000000-0000-4000-8000-000000000001';
const campaignId = '00000000-0000-4000-8000-000000000002';
const owner = '00000000-0000-4000-8000-000000000003';
const coordinator = '00000000-0000-4000-8000-000000000004';
const unrelated = '00000000-0000-4000-8000-000000000005';
const code = '01HJKMNPQR';
const eventId = '00000000-0000-4000-8000-000000000006';
const leader = '00000000-0000-4000-8000-000000000007';
const request = { ip: '203.0.113.70' } as never;

function fixture(status = 'IN_PROGRESS') {
  const query = jest.fn<(sql: string, params: unknown[]) => Promise<unknown>>().mockImplementation(async (sql) => {
    if (sql.includes('FROM assistance_request WHERE id')) return [{ id: requestId, tracking_code: code,
      reporter_user_id: owner, status, version: 4, work_cycle: 2, campaign_id: campaignId }];
    if (sql.includes('SELECT event_type,occurred_at')) return [];
    if (sql.includes('INSERT INTO request_event')) return [{ id: eventId }];
    if (sql.includes('INSERT INTO notice')) return [];
    if (sql.includes('FROM mission_request_projection p')) return [{ user_id: leader }];
    throw new Error(sql);
  });
  const manager = { query };
  const dataSource = { query };
  const idempotency = { execute: async (_source: unknown, command: { execute: (manager: unknown) => Promise<unknown> }) => command.execute(manager) };
  const sessions = {
    optional: jest.fn<() => Promise<{ userId: string } | null>>().mockResolvedValue(null),
    requestCoordinatorGrants: jest.fn().mockResolvedValue([
      { user_id: coordinator, scope_type: 'SYSTEM', campaign_id: null },
      { user_id: coordinator, scope_type: 'CAMPAIGN', campaign_id: campaignId },
      { user_id: unrelated, scope_type: 'CAMPAIGN', campaign_id: 'unrelated-campaign' },
    ]),
  };
  const access = new ReporterAccessService(dataSource as never);
  const lifecycle = { cancelForSafeReport: jest.fn(async () => true) };
  const service = new TrackingService(dataSource as never, idempotency as never, access, sessions as never, {} as never, {} as never, lifecycle as never);
  return { service, query, sessions, lifecycle };
}

it('records that the reporter is safe, preserving an accepted mission and alerting only scoped coordinators', async () => {
  const { service, query } = fixture();

  await expect(service.reportOutcome(requestId, { outcome: 'SAFE' }, 'test-key', code, request))
    .resolves.toMatchObject({ value: { outcome: 'SAFE' } });
  expect(query.mock.calls.filter(([sql]) => /^(UPDATE|DELETE)\b/.test(sql))).toEqual([]);
  expect(query.mock.calls[1]?.[0]).toContain('FOR UPDATE');
  const event = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO request_event'));
  expect(event?.[0]).toContain('from_status');
  expect(event?.[0]).toContain('$3,$3');
  expect(event?.[1]).toEqual([requestId, null, 'IN_PROGRESS', 'REPORTER_SAFE', 2]);
  const notice = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO notice'));
  expect(notice?.[1]).toEqual(expect.arrayContaining([[coordinator, leader]]));
  expect(JSON.stringify(notice?.[1])).not.toContain(unrelated);
  expect(JSON.stringify(notice?.[1])).not.toContain(code);
});

it('records a mistaken open SOS from a verified owner without a code', async () => {
  const { service, query, sessions } = fixture('SUBMITTED');
  sessions.optional.mockResolvedValue({ userId: owner });
  await expect(service.reportOutcome(requestId, { outcome: 'SENT_BY_MISTAKE' }, 'test-key', undefined, request))
    .resolves.toMatchObject({ value: { outcome: 'SENT_BY_MISTAKE' } });
  const event = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO request_event'));
  expect(event?.[1]).toEqual([requestId, owner, 'SUBMITTED', 'REPORTER_SENT_BY_MISTAKE', 2]);
});

it('rejects an unrelated session and invalid code without writing an event', async () => {
  const { service, query, sessions } = fixture();
  sessions.optional.mockResolvedValue({ userId: unrelated });

  await expect(service.reportOutcome(requestId, { outcome: 'SENT_BY_MISTAKE' }, 'test-key', 'INVALID', request))
    .rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(query.mock.calls.every(([sql]) => sql.startsWith('SELECT'))).toBe(true);
});

it('allows an owner without a tracking code but rejects a closed request', async () => {
  const { service, query, sessions } = fixture('CLOSED');
  sessions.optional.mockResolvedValue({ userId: owner });

  await expect(service.reportOutcome(requestId, { outcome: 'SENT_BY_MISTAKE' }, 'test-key', undefined, request))
    .rejects.toMatchObject({ code: 'STATE_TRANSITION_INVALID' });
  expect(query.mock.calls.every(([sql]) => sql.startsWith('SELECT'))).toBe(true);
});

it('requires live Identity verification for an owner acting without a code', async () => {
  const { service, sessions } = fixture();
  sessions.optional.mockRejectedValue(new AppError('IDENTITY_UNAVAILABLE', { status: 503 }));

  await expect(service.reportOutcome(requestId, { outcome: 'SAFE' }, 'test-key', undefined, request))
    .rejects.toMatchObject({ code: 'IDENTITY_UNAVAILABLE' });
});

it('does not alert coordinators again when the same report is repeated', async () => {
  const { service, query } = fixture();
  const answer = query.getMockImplementation()!;
  query.mockImplementation(async (sql, params) => sql.includes('SELECT event_type,occurred_at')
    ? [{ event_type: 'REPORTER_SAFE', occurred_at: new Date() }] : answer(sql, params));

  await expect(service.reportOutcome(requestId, { outcome: 'SAFE' }, 'another-key', code, request))
    .resolves.toMatchObject({ value: { outcome: 'SAFE' } });
  expect(query.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(false);
});

it('refuses a second, different outcome for the same work cycle with a Vietnamese conflict', async () => {
  const { service, query } = fixture();
  const answer = query.getMockImplementation()!;
  query.mockImplementation(async (sql, params) => sql.includes('SELECT event_type,occurred_at')
    ? [{ event_type: 'REPORTER_SAFE', occurred_at: new Date() }] : answer(sql, params));

  const failure = await service.reportOutcome(requestId, { outcome: 'SENT_BY_MISTAKE' }, 'third-key', code, request)
    .catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(AppError);
  expect(failure).toMatchObject({ code: 'REPORTER_OUTCOME_CONFLICT', status: 409 });
  expect((failure as AppError).userMessage).toContain('Đã an toàn');
  expect(query.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(false);
});

it('closes the SOS when the reporter says they are safe, but not for a mistaken report', async () => {
  const safe = fixture();
  await safe.service.reportOutcome(requestId, { outcome: 'SAFE' }, 'test-key', code, request);
  expect(safe.lifecycle.cancelForSafeReport).toHaveBeenCalledWith(requestId);

  const mistake = fixture();
  await mistake.service.reportOutcome(requestId, { outcome: 'SENT_BY_MISTAKE' }, 'test-key', code, request);
  expect(mistake.lifecycle.cancelForSafeReport).not.toHaveBeenCalled();
});

it('keeps the safe report when closing fails', async () => {
  const { service, lifecycle } = fixture();
  lifecycle.cancelForSafeReport.mockRejectedValue(new AppError('IDENTITY_UNAVAILABLE', { status: 503 }));
  await expect(service.reportOutcome(requestId, { outcome: 'SAFE' }, 'test-key', code, request))
    .resolves.toMatchObject({ value: { outcome: 'SAFE' } });
});
