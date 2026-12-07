import { jest } from '@jest/globals';
import { SupplyRequestsQueriesService } from '../src/supply-requests/supply-requests-queries.service';

describe('SupplyRequestsQueriesService', () => {
  it('returns a cursor and serves the next warehouse queue page', async () => {
    const firstId = '10000000-0000-4000-8000-000000000001';
    const secondId = '10000000-0000-4000-8000-000000000002';
    const createdAt = '2026-12-06T10:00:00.000000Z';
    const row = (id: string) => ({
      routed_delivery: false,
      delivered_at: null,
      id,
      mission_id: '10000000-0000-4000-8000-000000000003',
      request_id: '10000000-0000-4000-8000-000000000004',
      work_cycle: 1,
      campaign_id: null,
      team_id: '10000000-0000-4000-8000-000000000005',
      team_name: 'Đội cứu hộ',
      warehouse_id: '10000000-0000-4000-8000-000000000006',
      warehouse_name: 'Kho Huế',
      warehouse_address: null,
      warehouse_lat: null,
      warehouse_lng: null,
      status: 'HANDED_OVER',
      pickup_code: '123456',
      requested_by: '10000000-0000-4000-8000-000000000007',
      on_behalf: false,
      expires_at: createdAt,
      handed_over_by: null,
      handed_over_at: null,
      cancelled_by: null,
      cancelled_at: null,
      cancel_reason: null,
      version: 1,
      created_at: createdAt,
      updated_at: createdAt,
    });
    const query = jest.fn(async (sql: string, values: unknown[] = []) => {
      if (sql.includes('FROM supply_request_line')) return [];
      if (!sql.includes('FROM supply_request s JOIN warehouse')) return [];

      const page = values.length > 2 ? [row(secondId)] : [row(firstId), row(secondId)];
      return sql.includes('AS cursor_created_at')
        ? page.map((item) => ({ ...item, cursor_created_at: createdAt }))
        : page;
    });
    const service = new SupplyRequestsQueriesService(
      { query } as never,
      { require: jest.fn(async () => ({
        userId: '10000000-0000-4000-8000-000000000008',
        grants: [{ role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' }],
      })) } as never,
      {} as never,
    );

    const firstPage = await service.queue({ status: 'HANDED_OVER', limit: 1 }, {} as never);
    expect(firstPage).toMatchObject({ more: true, items: [{ id: firstId }] });
    expect(firstPage.cursor).toEqual(expect.any(String));

    const secondPage = await service.queue({ status: 'HANDED_OVER', limit: 1, cursor: firstPage.cursor as string }, {} as never);
    expect(secondPage).toMatchObject({ more: false, items: [{ id: secondId }] });
    expect(query.mock.calls[0]?.[0]).toContain('AS cursor_created_at');
  });
});
