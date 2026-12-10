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
