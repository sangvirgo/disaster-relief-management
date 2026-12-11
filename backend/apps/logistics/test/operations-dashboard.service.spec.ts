import { jest } from '@jest/globals';
import { OperationsDashboardService } from '../src/reports/operations-dashboard.service';

const reviewerId = '00000000-0000-4000-8000-000000000123';

describe('operations dashboard dispute visibility', () => {
  it('counts only disputes the current reviewer is allowed to see', async () => {
    const query = jest.fn(async (sql: string) => sql.includes('FROM donation_dispute x') ? [{ total: 3 }] : []);
    const sessions = {
      require: jest.fn(async () => ({
        userId: reviewerId,
        grants: [{ role_code: 'REVIEWER', scope_type: 'SYSTEM', campaign_id: null }],
      })),
    };
    const service = new OperationsDashboardService({ query } as never, sessions as never);

    await service.overview({} as never);

    const [sql, parameters] = query.mock.calls.find(([statement]) => statement.includes('FROM donation_dispute x')) ?? ['', []];
    expect(sql).toContain('NOT (EXISTS (SELECT 1 FROM receipt_count');
    expect(parameters).toEqual([null, reviewerId]);
  });
});
