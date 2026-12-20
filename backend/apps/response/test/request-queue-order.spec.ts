import { jest } from '@jest/globals';
import { encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { RequestOperationsQueriesService } from '../src/operations/request-operations.queries.service';
import { filtersHash } from '../src/operations/request-operations.helpers';

const requestId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const grants = [{
  role_code: 'COORDINATOR', scope_type: 'SYSTEM',
  campaign_id: null,
}] as const;

function makeService() {
  const dataSource = { query: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]) };
  const sessions = { require: jest.fn(async () => ({ userId, grants })) };
  const service = new RequestOperationsQueriesService(
    dataSource as never, sessions as never, { overdueMinutes: 15 }, {} as never,
  );
  return { service, dataSource };
}

describe('coordinator queue order', () => {
  it.each([
    ['DANGER_WAITING', "r.reporter_declared_danger AND r.status IN ('SUBMITTED','VERIFYING')"],
    ['VERIFY_OVERDUE', 'r.received_at <= now()'],
    ['AWAITING_TEAM', "r.status IN ('VERIFIED','TRIAGED') AND NOT EXISTS"],
    ['OFFER_OVERDUE', "m.request_id = r.id AND m.status = 'OFFERED'"],
  ])('uses the %s dashboard filter across all review lanes', async (attention, predicate) => {
    const { service, dataSource } = makeService();
    await service.queue({ attention }, {} as never);
    const [sql, values] = dataSource.query.mock.calls[0] as unknown as [string, unknown[]];
    const where = sql.slice(sql.lastIndexOf(') ai ON true'), sql.indexOf('ORDER BY r.received_at'));
    expect(where).toContain(predicate);
    expect(values).not.toContain('NORMAL');
    if (attention === 'VERIFY_OVERDUE') {
      expect(where).toContain("r.status IN ('SUBMITTED','VERIFYING')");
      expect(where).not.toContain('verifying_since');
    }
  });

  it.each([
    [{}, 'NORMAL'],
    [{ review_lane: 'RATE_LIMITED_REVIEW' }, 'RATE_LIMITED_REVIEW'],
  ])('filters the queue to one review lane for %j', async (filters, lane) => {
    const { service, dataSource } = makeService();
    await service.queue(filters, {} as never);
    const [sql, values] = dataSource.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/r\.review_lane=\$\d+/);
    expect(values).toContain(lane);
  });

  it('returns every review lane when review_lane=ALL is requested', async () => {
    const { service, dataSource } = makeService();
    await service.queue({ review_lane: 'ALL' }, {} as never);
    const [sql, values] = dataSource.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql.slice(sql.lastIndexOf(') ai ON true'), sql.indexOf('ORDER BY r.received_at'))).not.toContain('review_lane');
    expect(values).not.toContain('NORMAL');
    expect(values).not.toContain('ALL');
  });

  it('returns the need flags for relief-only and combined SOS', async () => {
    const { service, dataSource } = makeService();
    dataSource.query.mockResolvedValueOnce([false, true].map(needsRescue => ({
      id: requestId,
      status: 'SUBMITTED',
      review_lane: 'NORMAL',
      category: 'FLOOD',
      received_at: '2026-10-28T12:34:56Z',
      needs_rescue: needsRescue,
      needs_relief_supplies: true,
    })));

    await expect(service.queue({}, {} as never)).resolves.toMatchObject({ items: [
      { needs_rescue: false, needs_relief_supplies: true },
      { needs_rescue: true, needs_relief_supplies: true },
    ] });
  });

  it('uses descending keyset pagination so the latest requests appear first', async () => {
    const { service, dataSource } = makeService();
    const filters = {};
    const cursor = encodeKeysetCursor(
      ['2026-10-28T12:34:56.123456Z'], requestId,
      filtersHash(grants, userId, filters, 'requests'),
    );

    await service.queue({ ...filters, cursor }, {} as never);

    const [sql, values] = dataSource.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('ORDER BY r.received_at DESC,r.id DESC');
    expect(sql).toMatch(/\(r\.received_at,r\.id\)<\(\$\d+::timestamptz,\$\d+::uuid\)/);
    expect(values).toContain('2026-10-28T12:34:56.123456Z');
    expect(values).toContain(requestId);
  });

  it('filters the shared queue to requests without a campaign', async () => {
    const { service, dataSource } = makeService();

    await service.queue({ unassigned: 'true' }, {} as never);

    const [sql] = dataSource.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('r.campaign_id IS NULL');
  });

  it('finds SOS by tracking code or a normalized exact reporter phone while keeping phones masked', async () => {
    const { service, dataSource } = makeService();

    await service.queue({ q: '+84 (912) 345-678' } as never, {} as never);

    const [sql, values] = dataSource.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/COALESCE\(r\.dispatch_code,r\.tracking_code\) ILIKE \$\d+.*OR r\.reporter_contact_phone=\$\d+/s);
    expect(values).toContain('%+84 (912) 345-678%');
    expect(values).toContain('+84912345678');
    expect(sql).toContain("'******'||right(r.reporter_contact_phone,4)");
  });
});
