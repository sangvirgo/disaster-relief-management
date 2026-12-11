import { jest } from '@jest/globals';
import { SupplyRequestsQueriesService } from '../src/supply-requests/supply-requests-queries.service';

describe('SupplyRequestsQueriesService', () => {
  it('prefills the stated water and food needs and leaves unrelated fallback or AI suggestions at zero', async () => {
    const row = (category: string, extraction_source: string) => ({
      item_id: category, item_name: category, unit_code: 'CAI', unit_name: 'cái', unit_scale: 0,
      category, extraction_source, source: 'ESTIMATED', requested_quantity: '9', delivered: '1', reserved: '2', unsettled: '1',
    });
    const query = jest.fn(async (sql: string) => sql.includes('FROM fulfillment_cycle')
      ? [row('WATER', 'DEFAULT_BUNDLE'), row('FOOD', 'DEFAULT_BUNDLE'), row('MEDICINE', 'DEFAULT_BUNDLE'), row('BLANKET', 'GEMINI')]
      : []);
    const service = new SupplyRequestsQueriesService(
      { query } as never,
      { require: async () => ({ userId: 'member', grants: [] }) } as never,
      { getMission: async () => ({
        id: 'mission', request_id: 'sos', work_cycle: 1, member_user_ids: ['member'], supply_categories: ['WATER', 'FOOD'],
      }) } as never,
    );
    const suggestion = await service.suggestion({ mission_id: 'mission' }, {} as never);
    expect(suggestion.lines).toEqual([
      expect.objectContaining({ item_id: 'WATER', quantity: '5', basis: 'NORM' }),
      expect.objectContaining({ item_id: 'FOOD', quantity: '5', basis: 'NORM' }),
      expect.objectContaining({ item_id: 'MEDICINE', quantity: '0', basis: 'NORM' }),
      expect.objectContaining({ item_id: 'BLANKET', quantity: '0', basis: 'AI_TEXT' }),
    ]);
  });

  it('prefills ALIAS estimates even when their category was not inferred from the request text', async () => {
    const query = jest.fn(async (sql: string) => sql.includes('FROM fulfillment_cycle')
      ? [{ item_id: 'WATER', item_name: 'Nước', unit_code: 'CHAI', unit_name: 'chai', unit_scale: 0,
        category: 'WATER', extraction_source: 'ALIAS', source: 'ESTIMATED', requested_quantity: '3', delivered: '0', reserved: '0', unsettled: '0' }]
      : []);
    const service = new SupplyRequestsQueriesService(
      { query } as never,
      { require: async () => ({ userId: 'member', grants: [] }) } as never,
      { getMission: async () => ({
        id: 'mission', request_id: 'sos', work_cycle: 1, member_user_ids: ['member'], supply_categories: [],
      }) } as never,
    );

    await expect(service.suggestion({ mission_id: 'mission' }, {} as never))
      .resolves.toMatchObject({ lines: [expect.objectContaining({ item_id: 'WATER', quantity: '3' })] });
  });

  it('makes default catalog items selectable at zero when a route has no estimated line for them', async () => {
    const query = jest.fn(async (sql: string) => sql.includes('FROM need_norm')
      ? [{ item_id: 'blanket', item_name: 'Chăn', unit_code: 'CAI', unit_name: 'cái' }]
      : []);
    const service = new SupplyRequestsQueriesService(
      { query } as never,
      { require: async () => ({ userId: 'member', grants: [] }) } as never,
      { getMission: async () => ({ id: 'mission', request_id: 'sos', work_cycle: 1, member_user_ids: ['member'], is_routed: true }) } as never,
    );
    const suggestion = await service.suggestion({ mission_id: 'mission', request_id: 'sos' }, {} as never);
    expect(suggestion).toMatchObject({ lines: [{ item_id: 'blanket', quantity: '0' }], warehouse_preview: null });
    expect(query.mock.calls).toHaveLength(2);
  });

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
