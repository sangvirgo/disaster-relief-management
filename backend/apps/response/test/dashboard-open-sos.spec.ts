import type { Request } from 'express';
import { jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import { DashboardService } from '../src/dashboard/dashboard.service';

it('excludes all terminal SOS from the open aggregate and recent open list', async () => {
  const query = jest.fn(async (_sql: string) => []);
  const sessions = { require: async () => ({ grants: [{ role_code: 'ADMIN', scope_type: 'SYSTEM' }], userId: 'admin' }) };
  const service = new DashboardService({ query } as unknown as DataSource, sessions as never, { offerOverdueMinutes: 10 });

  await service.overview({} as Request);

  const terminalStatuses = ['RESOLVED', 'CLOSED', 'REJECTED', 'DUPLICATE', 'CANCELLED'];
  for (const index of [0, 3]) {
    const sql = query.mock.calls[index]?.[0] ?? '';
    const exclusion = /status NOT IN \(([^)]+)\)/.exec(sql)?.[1];
    expect(exclusion?.match(/\w+/g)?.sort()).toEqual([...terminalStatuses].sort());
  }
});

it('counts active missions once per status and computes overdue offers separately', async () => {
  const query = jest.fn(async (sql: string) => (sql.includes('active_by_status')
    ? [{ active_by_status: { OFFERED: 1, ACCEPTED: 1, EN_ROUTE: 1 }, overdue_offers: 1 }]
    : []));
  const sessions = { require: async () => ({ grants: [{ role_code: 'ADMIN', scope_type: 'SYSTEM' }], userId: 'admin' }) };
  const service = new DashboardService({ query } as unknown as DataSource, sessions as never, { offerOverdueMinutes: 10 });

  const overview = await service.overview({} as Request) as { missions: { active_by_status: Record<string, number>; overdue_offers: number } };

  const missionSql = query.mock.calls.map((call) => call[0] as string).find((sql) => sql.includes('active_by_status')) ?? '';
  expect(missionSql).not.toMatch(/GROUP BY m\.status, overdue/);
  expect(missionSql).toContain('GROUP BY m.status) x');
  expect(overview.missions).toEqual({ active_by_status: { OFFERED: 1, ACCEPTED: 1, EN_ROUTE: 1 }, overdue_offers: 1 });
});

it('counts CLOSED requests in the resolved SOS total', async () => {
  const query = jest.fn(async (sql: string) => (sql.includes('AS resolved_total') ? [{ resolved_total: 3 }] : []));
  const sessions = { require: async () => ({ grants: [{ role_code: 'ADMIN', scope_type: 'SYSTEM' }], userId: 'admin' }) };
  const service = new DashboardService({ query } as unknown as DataSource, sessions as never, { offerOverdueMinutes: 10 });

  const overview = await service.overview({} as Request) as { requests: { resolved_total: number } };

  const requestSql = query.mock.calls[0]?.[0] ?? '';
  expect(requestSql).toContain("WHERE status IN ('RESOLVED','CLOSED')");
  expect(overview.requests.resolved_total).toBe(3);
});

it('counts availability categories as a partition of active teams', async () => {
  const query = jest.fn(async (sql: string) => (sql.includes('AS total') ? [{
    total: 3, available: 1, dispatch_ready: 1, unavailable: 1, on_mission: 1, position_missing_or_stale: 1,
  }] : []));
  const sessions = { require: async () => ({ grants: [{ role_code: 'ADMIN', scope_type: 'SYSTEM' }], userId: 'admin' }) };
  const service = new DashboardService({ query } as unknown as DataSource, sessions as never, { offerOverdueMinutes: 10 });

  const overview = await service.overview({} as Request) as { teams: { total: number; available: number; unavailable: number; on_mission: number } };

  const teamsSql = query.mock.calls.map((call) => call[0] as string).find((sql) => sql.includes('AS total')) ?? '';
  const normalized = teamsSql.replace(/\s+/gu, ' ');
  expect(normalized).toContain("COUNT(*) FILTER (WHERE availability = 'AVAILABLE' AND NOT EXISTS (SELECT 1 FROM mission");
  expect(normalized).toContain("COUNT(*) FILTER (WHERE availability <> 'AVAILABLE' AND NOT EXISTS (SELECT 1 FROM mission");
  expect(normalized).toContain('COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM mission');
  expect(overview.teams.available + overview.teams.unavailable + overview.teams.on_mission).toBe(overview.teams.total);
});
