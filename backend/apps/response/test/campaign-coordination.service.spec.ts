import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import type { IdempotencyService } from '@c48/technical/idempotency/idempotency';
import type { ReporterSession, ReporterSessionService } from '../src/requests/reporter-session';
import { CampaignCoordinationService } from '../src/campaigns/campaign-coordination.service';

const campaignA = '00000000-0000-4000-8000-0000000000a1';
const campaignB = '00000000-0000-4000-8000-0000000000b2';
const userId = '00000000-0000-4000-8000-0000000000c3';
const request = {} as never;

function fixture(grants: ReporterSession['grants'], managerHandler?: (sql: string, values?: unknown[]) => unknown[]) {
  const managerQuery = jest.fn(async (sql: string, values?: unknown[]) => managerHandler?.(sql, values) ?? []);
  const manager = { query: managerQuery } as unknown as EntityManager;
  const dataSourceQuery = jest.fn(async (sql: string, values?: unknown[]) => managerHandler?.(sql, values) ?? []);
  const dataSource = { query: dataSourceQuery } as unknown as DataSource;
  const sessions = { require: jest.fn(async () => ({ userId, grants })) } as unknown as ReporterSessionService;
  const idempotency = {
    execute: jest.fn(async (_source: DataSource, command: Parameters<IdempotencyService['execute']>[1]) => {
      const outcome = await command.execute(manager);
      return { status: outcome.status, value: outcome.value, replay: false };
    }),
  } as unknown as IdempotencyService;
  return { service: new CampaignCoordinationService(dataSource, sessions, idempotency), managerQuery, dataSourceQuery, idempotency };
}

describe('CampaignCoordinationService SOS preview', () => {
  const sub = [{ role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: null }] as ReporterSession['grants'];
  const point = { id: campaignA, status: 'TRIAGED', priority: 'P1', overdue: true,
    latitude: 10.777, longitude: 106.701, cursor_received_at: '2026-12-01T01:00:00.123456Z',
    tracking_code: 'MUST-NOT-LEAK', description: 'PRIVATE', reporter_contact_phone: 'PRIVATE' };

  it('allows preview before engagement and allowlists approximate location, priority and overdue only', async () => {
    const { service, dataSourceQuery, idempotency } = fixture(sub, sql => sql.startsWith('SELECT 1') ? [{}] : [point]);
    await expect(service.sosPreview(campaignA, {}, request)).resolves.toEqual({
      items: [{ id: campaignA, status: 'TRIAGED', priority: 'P1', overdue: true,
        approx_location: { latitude: 10.777, longitude: 106.701 } }], more: false,
    });
    expect(idempotency.execute).not.toHaveBeenCalled();
    const [sql, values] = dataSourceQuery.mock.calls[1]!;
    expect(values?.[0]).toBe(campaignA);
    expect(sql).toContain("c.status='ACTIVE'");
    expect(sql).toContain('r.canonical_request_id IS NULL');
    expect(sql).toContain('round(ST_Y(s.location::geometry)::numeric,3)');
    expect(sql).not.toContain('review_lane=');
    expect(sql).not.toContain('tracking_code');
  });

  it('rejects non-coordinators and propagates unauthenticated errors before reading data', async () => {
    const denied = fixture([{ role_code: 'VOLUNTEER', scope_type: 'SYSTEM' }]);
    await expect(denied.service.sosPreview(campaignA, {}, request)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(denied.dataSourceQuery).not.toHaveBeenCalled();
    const anonymous = fixture([]);
    (anonymous.service as unknown as { sessions: { require: () => Promise<never> } }).sessions.require = async () => {
      throw { code: 'UNAUTHENTICATED', status: 401 };
    };
    await expect(anonymous.service.sosPreview(campaignA, {}, request)).rejects.toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    expect(anonymous.dataSourceQuery).not.toHaveBeenCalled();
  });

  it('does not preview inactive or nonexistent campaigns', async () => {
    const { service, dataSourceQuery } = fixture(sub);
    await expect(service.sosPreview(campaignA, {}, request)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(dataSourceQuery).toHaveBeenCalledTimes(1);
  });

  it('preserves microseconds for the next page and binds cursors to campaign and caller', async () => {
    const fx = fixture(sub, sql => sql.startsWith('SELECT 1') ? [{}] : [point, { ...point, id: campaignB }]);
    const first = await fx.service.sosPreview(campaignA, { limit: 1 }, request);
    expect(first.more).toBe(true);
    const cursor = String(first.cursor);
    await fx.service.sosPreview(campaignA, { limit: 1, cursor }, request);
    expect(fx.dataSourceQuery.mock.calls.at(-1)?.[1]?.slice(2)).toEqual([point.cursor_received_at, campaignA, 2]);
    await expect(fx.service.sosPreview(campaignB, { cursor }, request)).rejects.toMatchObject({ code: 'CURSOR_INVALID' });
    const other = fixture(sub);
    (other.service as unknown as { sessions: { require: () => Promise<unknown> } }).sessions.require = async () => ({ userId: campaignB, grants: sub });
    await expect(other.service.sosPreview(campaignA, { cursor }, request)).rejects.toMatchObject({ code: 'CURSOR_INVALID' });
  });
});

describe('CampaignCoordinationService history filters', () => {
  function historyFixture() {
    const result = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }], sql => {
      if (sql.includes('SELECT 1 FROM campaign WHERE')) return [{}];
      if (!sql.includes('WITH timeline AS')) return [];
      return [campaignA, campaignB].map(id => ({ id, occurred_at: '2026-11-28T01:00:00.000Z',
        cursor_occurred_at: '2026-11-28T01:00:00.000000Z', event_type: 'MISSION_COMPLETED',
        actor_user_id: null, request_id: null, mission_id: id, payload: {} }));
    });
    (result.service as unknown as { sessions: { lookupUsers: () => Promise<unknown[]> } }).sessions.lookupUsers = async () => [];
    return result;
  }

  it('filters meaningful canonical transitions and category before keyset pagination', async () => {
    const { service, dataSourceQuery } = historyFixture();
    await service.history(campaignA, undefined, 1, request, { view: 'milestones', kind: 'mission' });
    const [sql, values] = dataSourceQuery.mock.calls.find(([sql]) => sql.includes('WITH timeline AS'))!;
    expect(sql.indexOf('event_type=ANY($5')).toBeLessThan(sql.indexOf('LIMIT $4'));
    expect(sql).toContain("NOT (source='request' AND event_type LIKE 'MISSION_%')");
    expect(values?.[4]).toEqual(expect.arrayContaining(['REQUEST_VERIFIED', 'PRIORITY_REDUCED', 'MISSION_ON_SCENE', 'MISSION_COMPLETED']));
    expect(values?.[4]).not.toEqual(expect.arrayContaining(['REQUEST_SUBMITTED']));
    expect(values?.[5]).toBe('mission');
  });

  it('retains the complete legacy view and binds filtered cursors to view and category', async () => {
    const { service, dataSourceQuery } = historyFixture();
    const full = await service.history(campaignA, undefined, 1, request);
    const query = dataSourceQuery.mock.calls.find(([sql]) => sql.includes('WITH timeline AS'))!;
    expect(query[1]?.slice(4)).toEqual([null, null]);
    await expect(service.history(campaignA, String(full.cursor), 1, request, { view: 'full' })).resolves.toBeDefined();
    const filtered = await service.history(campaignA, undefined, 1, request, { view: 'milestones', kind: 'mission' });
    await expect(service.history(campaignA, String(filtered.cursor), 1, request, { view: 'milestones', kind: 'sos' }))
      .rejects.toMatchObject({ code: 'CURSOR_INVALID' });
    await expect(service.history(campaignA, String(filtered.cursor), 1, request)).rejects.toMatchObject({ code: 'CURSOR_INVALID' });
  });
});

describe('CampaignCoordinationService triage', () => {
  it('pages the unassigned SOS queue newest first with a matching descending cursor', async () => {
    const time = new Date('2026-11-28T03:00:00.123Z');
    const found = [campaignB, campaignA, userId].map(id => ({ id, tracking_code: 'SYNTHETIC',
      status: 'SUBMITTED', version: 1, campaign_match_state: 'UNMATCHED', priority: null,
      received_at: time, latitude: 17, longitude: 106, campaign_candidate_ids: [], needs_relief_supplies: false }));
    const { service, dataSourceQuery } = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }], (sql, values) => {
      if (sql.includes('count(*)')) return [{ total: 3 }];
      if (sql.includes('date_trunc') && sql.includes('SELECT r.id')) return values?.length === 1 ? found : found.slice(2);
      return [];
    });
    const first = await service.commonQueueSuggestions({ limit: 2 }, request) as { cursor: string; requests: Array<{ id: string }>; more: boolean };
    expect(first.requests.map(row => row.id)).toEqual([campaignB, campaignA]);
    expect(first.more).toBe(true);
    const second = await service.commonQueueSuggestions({ limit: 2, cursor: first.cursor }, request) as { requests: Array<{ id: string }> };
    expect(second.requests.map(row => row.id)).toEqual([userId]);
    const pageQueries = dataSourceQuery.mock.calls.filter(([sql]) => sql.includes('date_trunc') && sql.includes('SELECT r.id'));
    expect(pageQueries[0]?.[0]).toContain("ORDER BY date_trunc('milliseconds',r.received_at) DESC,r.id DESC");
    expect(pageQueries[1]?.[0]).toMatch(/\(date_trunc\('milliseconds',r\.received_at\),r\.id\)</);
    expect(pageQueries[1]?.[1]).toEqual([time.toISOString(), campaignA, 3]);
  });

  it('sorts deterministically by P1, P2, overdue, wait, fewer coordinators, then id', async () => {
    const rows = [
      { id: campaignB, name: 'B', status: 'ACTIVE', highest_priority: null, highest_priority_unhandled_count: 0,
        p1_count: 0, p2_count: 8, p3_count: 0, p4_count: 0, overdue_count: 99, longest_wait_seconds: 99_000, active_coordinator_count: 0 },
      { id: campaignA, name: 'A', status: 'ACTIVE', highest_priority: 'P1', highest_priority_unhandled_count: 1,
        p1_count: 1, p2_count: 0, p3_count: 0, p4_count: 0, overdue_count: 0, longest_wait_seconds: 0, active_coordinator_count: 0 },
      { id: '00000000-0000-4000-8000-0000000000c4', name: 'C', status: 'ACTIVE', highest_priority: 'P2', highest_priority_unhandled_count: 2,
        p1_count: 0, p2_count: 2, p3_count: 0, p4_count: 0, overdue_count: 1, longest_wait_seconds: 5_000, active_coordinator_count: 0 },
      { id: '00000000-0000-4000-8000-0000000000c5', name: 'D', status: 'ACTIVE', highest_priority: 'P2', highest_priority_unhandled_count: 2,
        p1_count: 0, p2_count: 2, p3_count: 0, p4_count: 0, overdue_count: 1, longest_wait_seconds: 5_000, active_coordinator_count: 1 },
    ];
    const { service, dataSourceQuery } = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }], () => rows);

    const result = await service.triage(request) as { items: Array<{ id: string; urgency: { reason_codes: string[] }; urgency_reasons_vi: string[] }> };

    expect(result.items.map((item) => item.id)).toEqual([
      campaignA, campaignB, '00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000c5',
    ]);
    expect(result.items[0]?.urgency.reason_codes).toEqual(['P1_UNHANDLED', 'NO_COORDINATOR']);
    expect(result.items[0]?.urgency_reasons_vi.every((label) => /[\u00C0-\u024F]/u.test(label))).toBe(true);
    expect(dataSourceQuery.mock.calls[0]?.[0]).toContain("WHERE c.status='ACTIVE'");
  });

  it('refuses overview without a system coordinator grant', async () => {
    const { service, dataSourceQuery } = fixture([{ role_code: 'VOLUNTEER', scope_type: 'SYSTEM' }]);
    await expect(service.overview(request)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(dataSourceQuery).not.toHaveBeenCalled();
  });

  it('shows a sub-coordinator only ACTIVE campaigns and never the unassigned-queue counts', async () => {
    const { service, dataSourceQuery } = fixture([{ role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: null }]);
    (service as unknown as { sessions: { lookupUsers: () => Promise<unknown[]> } }).sessions.lookupUsers = async () => [];
    await expect(service.overview(request)).resolves.toEqual({ items: [] });
    expect(dataSourceQuery).toHaveBeenCalledTimes(1);
    expect(dataSourceQuery.mock.calls[0]?.[0]).toContain("WHERE c.status='ACTIVE'");
  });

  it('counts only open, canonical reports awaiting an area in the primary overview', async () => {
    const { service, dataSourceQuery } = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }]);
    (service as unknown as { sessions: { lookupUsers: () => Promise<unknown[]> } }).sessions.lookupUsers = async () => [];
    await service.overview(request);
    const sql = dataSourceQuery.mock.calls[1]?.[0];
    expect(sql).toContain('canonical_request_id IS NULL');
    expect(sql).toContain("status IN ('SUBMITTED','VERIFYING','VERIFIED','TRIAGED','DISPATCHED','IN_PROGRESS','RESOLVING')");
  });

  it('keeps the unassigned-SOS suggestions for the primary coordinator only', async () => {
    const { service, dataSourceQuery } = fixture([{ role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: null }]);
    await expect(service.commonQueueSuggestions({}, request)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(dataSourceQuery).not.toHaveBeenCalled();
  });

  it('lets a sub-coordinator read only the history of campaigns it has worked on', async () => {
    const worked = fixture([{ role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: null }], (sql) =>
      sql.includes('FROM campaign WHERE id') || sql.includes('FROM campaign_engagement WHERE campaign_id') ? [{}] : []);
    (worked.service as unknown as { sessions: { lookupUsers: () => Promise<unknown[]> } }).sessions.lookupUsers = async () => [];
    await expect(worked.service.historySummary(campaignA, request)).resolves.toBeDefined();
    const never = fixture([{ role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: null }], (sql) =>
      sql.includes('FROM campaign WHERE id') ? [{}] : []);
    await expect(never.service.historySummary(campaignA, request)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
  });
});

describe('CampaignCoordinationService engagements', () => {
  it('requires an ACTIVE campaign and inserts one open engagement through the unique-index upsert', async () => {
    const now = new Date();
    const engagement = { id: '00000000-0000-4000-8000-0000000000e1', campaign_id: campaignA, user_id: userId,
      started_at: now, last_active_at: now, ended_at: null, ended_reason: null };
    const { service, managerQuery } = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }], (sql) => {
      if (sql.includes('FROM campaign WHERE')) return [{ id: campaignA, status: 'ACTIVE' }];
      if (sql.includes('FROM campaign_engagement WHERE campaign_id')) return [];
      if (sql.includes('count(*)::int AS count')) return [{ count: 0 }];
      if (sql.includes('INSERT INTO campaign_engagement')) return [engagement];
      return [];
    });

    const result = await service.engage(campaignA, 'idempotency-key', request);

    expect(result.value).toMatchObject({ campaign_id: campaignA, user_id: userId, active: true });
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('ON CONFLICT (campaign_id,user_id) WHERE ended_at IS NULL'))).toBe(true);
  });

  it('rejects PAUSED campaigns and enforces the three-session cap with Vietnamese copy', async () => {
    const paused = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }], (sql) =>
      sql.includes('FROM campaign WHERE') ? [{ id: campaignA, status: 'PAUSED' }] : []);
    await expect(paused.service.engage(campaignA, 'key-paused', request)).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_ACTIVE', status: 409 });

    const limited = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }], (sql) => {
      if (sql.includes('FROM campaign WHERE')) return [{ id: campaignA, status: 'ACTIVE' }];
      if (sql.includes('FROM campaign_engagement WHERE campaign_id')) return [];
      if (sql.includes('count(*)::int AS count')) return [{ count: 3 }];
      return [];
    });
    await expect(limited.service.engage(campaignA, 'key-limited', request)).rejects.toMatchObject({
      code: 'ENGAGEMENT_LIMIT_REACHED', status: 409, userMessage: 'Bạn chỉ có thể điều phối tối đa 3 chiến dịch cùng lúc.',
    });
  });

  it('lets the primary coordinator engage a campaign like other coordinators', async () => {
    const { service, idempotency } = fixture([{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }], (sql) => {
      if (sql.includes('FROM campaign WHERE id')) return [{ id: campaignA, status: 'ACTIVE' }];
      if (sql.includes('count(*)')) return [{ count: 0 }];
      if (sql.includes('INSERT INTO campaign_engagement')) {
        return [{ id: '00000000-0000-4000-8000-0000000000e1', campaign_id: campaignA, user_id: userId,
          started_at: new Date(), last_active_at: new Date(), ended_at: null, ended_reason: null }];
      }
      return [];
    });
    const result = await service.engage(campaignA, 'key-main', request);
    expect(idempotency.execute).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(201);
  });
});
