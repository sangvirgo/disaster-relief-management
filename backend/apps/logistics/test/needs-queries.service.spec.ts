import type { DataSource } from 'typeorm';
import type { Request } from 'express';
import { jest } from '@jest/globals';
import { NeedsQueriesService } from '../src/needs/needs-queries.service';
import type { LogisticsSessionService } from '../src/auth/logistics-session.service';

const requestId = '11111111-1111-4111-8111-111111111111';
const cycleId = '22222222-2222-4222-8222-222222222222';
const needId = '33333333-3333-4333-8333-333333333333';

describe('NeedsQueriesService', () => {
  it('uses the Response-attested exact campaign and cycle for a floating coordinator resolution read', async () => {
    const query = jest.fn().mockResolvedValueOnce([{ id: cycleId, state: 'OPEN' }]).mockResolvedValueOnce([]);
    const service = new NeedsQueriesService({ query } as unknown as DataSource, {
      require: jest.fn(async () => ({ userId: needId, grants: [{ role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: null }] })),
    } as unknown as LogisticsSessionService);
    await expect(service.fulfillment(requestId, { work_cycle: 2 }, {} as Request, cycleId)).resolves.toMatchObject({ needs: [] });
    expect(query.mock.calls[0]?.[0]).toContain('c.request_id=$1 AND c.campaign_id=$2 AND c.work_cycle=$3');
    expect(query.mock.calls[0]?.[1]).toEqual([requestId, cycleId, 2]);
  });

  it.each([undefined, 2])('does not grant floating coordinators public NEED_MANAGE access (cycle %s)', async (work_cycle) => {
    const query = jest.fn();
    const service = new NeedsQueriesService({ query } as unknown as DataSource, {
      require: jest.fn(async () => ({ userId: needId, grants: [{ role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: null }] })),
    } as unknown as LogisticsSessionService);
    await expect(service.fulfillment(requestId, { work_cycle }, {} as Request)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(query).not.toHaveBeenCalled();
    if (work_cycle === undefined) {
      await expect(service.fulfillment(requestId, {}, {} as Request, cycleId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('returns a scoped fulfillment board with derived totals and bounded contributions', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ id: cycleId, request_id: requestId, work_cycle: 2,  campaign_id: null, state: 'OPEN' }])
      .mockResolvedValueOnce([{
        id: needId, cycle_id: cycleId, request_id: requestId, work_cycle: 2,
        campaign_id: null, item_id: '55555555-5555-4555-8555-555555555555', item_name: 'Nước sạch',
        unit_code: 'BOTTLE', unit_name: 'Chai', unit_scale: 0, original: '10.000', requested: '10.000',
        committed_reserved: '4.000', issued_unsettled: '2.000', delivered: '3.000',
        cancelled_remaining: null, status: 'PARTIALLY_FULFILLED', source: 'DECLARED', estimate_basis: null,
        reference_estimate_quantity: null, created_at: '2026-10-13T00:00:00.000Z',
        contributions: [{
          id: '66666666-6666-4666-8666-666666666666', warehouse_id: '77777777-7777-4777-8777-777777777777',
          warehouse_name: 'Kho Bắc', quantity: '10.000', released_quantity: '0.000', issued_quantity: '0.000',
          delivered_quantity: '0.000',
          created_by_user_id: '88888888-8888-4888-8888-888888888888', created_at: '2026-10-13T00:00:00.000Z',
        }],
        contributions_more: false,
      }]);
    const dataSource = { query } as unknown as DataSource;
    const sessions = {
      require: jest.fn(async () => ({
        userId: '88888888-8888-4888-8888-888888888888', identityHeaders: {},
        grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }],
      })),
    } as unknown as LogisticsSessionService;
    const service = new NeedsQueriesService(dataSource, sessions);

    const result = await service.fulfillment(requestId, { work_cycle: 2 } as never, {} as Request);
    expect(result).toEqual({
      needs: [{
        id: needId,
        item: { id: '55555555-5555-4555-8555-555555555555', name: 'Nước sạch' },
        unit: { code: 'BOTTLE', display_name: 'Chai', scale: 0 },
        original: '10', requested: '10', committed_reserved: '4', issued_unsettled: '2', delivered: '3',
        outstanding: '7', cancelled_remaining: null, status: 'PARTIALLY_FULFILLED',
        source: 'DECLARED', estimate: null, estimate_reference_quantity: null, reason_codes: [],
        blocks_auto_resolution: true,
        contributions: {
          items: [{
            id: '66666666-6666-4666-8666-666666666666', warehouse_id: '77777777-7777-4777-8777-777777777777',
            warehouse_name: 'Kho Bắc', quantity: '10', reserved_remaining: '10', issued_unsettled: '0',
            delivered: '0', returned: '0', created_by_user_id: '88888888-8888-4888-8888-888888888888',
            created_at: '2026-10-13T00:00:00.000Z',
          }],
          more: false,
        },
      }],
      cycle_state: 'OPEN',
      generated_at: expect.any(String),
    });
    expect(sessions.require).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(2);
    const boardSql = query.mock.calls[1]?.[0];
    const boardSelect = String(boardSql).split('FROM relief_need n', 1)[0];
    expect(boardSelect).toContain('contribution.contributions,contribution.contributions_more');
  });

  it('marks only stated estimated needs as automatic blockers when an app supply cycle exists', async () => {
    const estimate = (category: string) => ({ category, extraction: { source: 'DEFAULT_BUNDLE' } });
    const query = jest.fn()
      .mockResolvedValueOnce([{ id: cycleId, request_id: requestId, work_cycle: 2, campaign_id: null, state: 'OPEN' }])
      .mockResolvedValueOnce([
        { id: needId, cycle_id: cycleId, request_id: requestId, work_cycle: 2, campaign_id: null, item_id: 'water',
          item_name: 'Nước', unit_code: 'BOTTLE', unit_name: 'Chai', unit_scale: 0, original: '12', requested: '12',
          committed_reserved: '0', issued_unsettled: '0', delivered: '0', cancelled_remaining: null,
          status: 'OPEN', source: 'ESTIMATED', estimate_basis: estimate('WATER'), reference_estimate_quantity: null,
          version: 1, created_at: new Date(), cursor_created_at: '2026-12-11T00:00:00.000Z' },
        { id: '44444444-4444-4444-8444-444444444444', cycle_id: cycleId, request_id: requestId, work_cycle: 2,
          campaign_id: null, item_id: 'blanket', item_name: 'Chăn', unit_code: 'PCS', unit_name: 'Cái', unit_scale: 0,
          original: '4', requested: '4', committed_reserved: '0', issued_unsettled: '0', delivered: '0',
          cancelled_remaining: null, status: 'OPEN', source: 'ESTIMATED', estimate_basis: estimate('BLANKET'),
          reference_estimate_quantity: null, version: 1, created_at: new Date(), cursor_created_at: '2026-12-11T00:00:01.000Z' },
      ])
      .mockResolvedValueOnce([{ has_supply_activity: true }]);
    const service = new NeedsQueriesService({ query } as unknown as DataSource, {
      require: jest.fn(async () => ({ userId: needId, identityHeaders: {}, grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }] })),
    } as unknown as LogisticsSessionService);

    const result = await service.fulfillment(requestId, { work_cycle: 2, stated_categories: 'WATER' }, {} as Request);

    expect(result).toMatchObject({ needs: [
      { item: { name: 'Nước' }, blocks_auto_resolution: true },
      { item: { name: 'Chăn' }, blocks_auto_resolution: false },
    ] });
    expect(query.mock.calls[2]?.[0]).toContain('supply_request_target');
    expect(query.mock.calls[2]?.[0]).toContain('FROM commitment cm');
  });

  it('does not mark an estimated need as a blocker without app supply activity', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ id: cycleId, request_id: requestId, work_cycle: 2, campaign_id: null, state: 'OPEN' }])
      .mockResolvedValueOnce([{
        id: needId, cycle_id: cycleId, request_id: requestId, work_cycle: 2, campaign_id: null, item_id: 'water',
        item_name: 'Nước', unit_code: 'BOTTLE', unit_name: 'Chai', unit_scale: 0, original: '12', requested: '12',
        committed_reserved: '0', issued_unsettled: '0', delivered: '0', cancelled_remaining: null,
        status: 'OPEN', source: 'ESTIMATED', estimate_basis: { category: 'WATER', extraction: { source: 'DEFAULT_BUNDLE' } },
        reference_estimate_quantity: null, version: 1, created_at: new Date(), cursor_created_at: '2026-12-11T00:00:00.000Z',
      }])
      .mockResolvedValueOnce([{ has_supply_activity: false }]);
    const service = new NeedsQueriesService({ query } as unknown as DataSource, {
      require: jest.fn(async () => ({ userId: needId, identityHeaders: {}, grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }] })),
    } as unknown as LogisticsSessionService);

    await expect(service.fulfillment(requestId, { work_cycle: 2, stated_categories: 'WATER' }, {} as Request))
      .resolves.toMatchObject({ needs: [{ blocks_auto_resolution: false }] });
  });

  it('does not query needs when the active actor has no matching scope', async () => {
    const query = jest.fn();
    const service = new NeedsQueriesService(
      { query } as unknown as DataSource,
      { require: jest.fn(async () => ({ userId: needId, grants: [], identityHeaders: {} })) } as unknown as LogisticsSessionService,
    );

    await expect(service.fulfillment(requestId, { work_cycle: 1 } as never, {} as Request)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('applies scope predicates before keyset pagination on the needs list', async () => {
    const query = jest.fn(async () => []);
    const service = new NeedsQueriesService(
      { query } as unknown as DataSource,
      { require: jest.fn(async () => ({
        userId: needId,
        identityHeaders: {},
        grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }],
      })) } as unknown as LogisticsSessionService,
    );

    await expect(service.list({ request_id: requestId, work_cycle: 2, limit: 10 }, {} as Request)).resolves.toMatchObject({ items: [], more: false });
    const [sql, values] = query.mock.calls[0]!;
    expect(sql).toContain('WHERE (TRUE) AND c.request_id=$1 AND c.work_cycle=$2');
    expect(sql).toContain('ORDER BY n.created_at,n.id LIMIT $3');
    expect(values).toEqual([requestId, 2, 11]);
  });

  it('preserves PostgreSQL microseconds in the needs-list cursor', async () => {
    const cursorTime = '2026-10-13T00:00:00.000123Z';
    const row = {
      id: needId, cycle_id: cycleId, request_id: requestId, work_cycle: 2,
      campaign_id: null, item_id: '55555555-5555-4555-8555-555555555555', item_name: 'Nước sạch',
      unit_code: 'BOTTLE', unit_name: 'Chai', unit_scale: 0, original: '10.000', requested: '10.000',
      committed_reserved: '0.000', issued_unsettled: '0.000', delivered: '0.000',
      cancelled_remaining: null, status: 'OPEN', version: 1, created_at: cursorTime, cursor_created_at: cursorTime,
    };
    const query = jest.fn().mockResolvedValueOnce([row, { ...row, id: '99999999-9999-4999-8999-999999999999' }]).mockResolvedValueOnce([]);
    const service = new NeedsQueriesService(
      { query } as unknown as DataSource,
      { require: jest.fn(async () => ({
        userId: needId,
        identityHeaders: {},
        grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }],
      })) } as unknown as LogisticsSessionService,
    );

    const firstPage = await service.list({ request_id: requestId, work_cycle: 2, limit: 1 }, {} as Request);
    await service.list({ request_id: requestId, work_cycle: 2, limit: 1, cursor: firstPage.cursor as string }, {} as Request);

    const values = query.mock.calls[1]?.[1] as unknown[];
    expect(values[2]).toBe(cursorTime);
    expect(String(query.mock.calls[1]?.[0])).toContain('(n.created_at,n.id)>($3::timestamptz,$4::uuid)');
  });

  it('paginates full commitment contributions with a scoped time and id cursor', async () => {
    const first = {
      id: '66666666-6666-4666-8666-666666666666', warehouse_id: '77777777-7777-4777-8777-777777777777',
      warehouse_name: 'Kho Bắc', quantity: '10.00', released_quantity: '1.00', issued_quantity: '2.00',
      delivered_quantity: '1.00',
      created_by_user_id: '88888888-8888-4888-8888-888888888888',
      created_at: '2026-10-13T00:00:00.000123Z', cursor_created_at: '2026-10-13T00:00:00.000123Z',
    };
    const query = jest.fn()
      .mockResolvedValueOnce([{ id: needId,  campaign_id: null, unit_scale: 2 }])
      .mockResolvedValueOnce([first, { ...first, id: '99999999-9999-4999-8999-999999999999' }])
      .mockResolvedValueOnce([{ id: needId,  campaign_id: null, unit_scale: 2 }])
      .mockResolvedValueOnce([]);
    const service = new NeedsQueriesService(
      { query } as unknown as DataSource,
      { require: jest.fn(async () => ({
        userId: needId,
        identityHeaders: {},
        grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }],
      })) } as unknown as LogisticsSessionService,
    );

    const page = await service.contributions(needId, { limit: 1 }, {} as Request);
    expect(page).toMatchObject({
      more: true,
      items: [{ reserved_remaining: '7.00', issued_unsettled: '1.00', created_by_user_id: first.created_by_user_id }],
      cursor: expect.any(String),
    });
    expect(query.mock.calls[0]?.[0]).toContain('WHERE n.id=$1 AND (TRUE)');
    await expect(service.contributions(needId, { cursor: page.cursor as string, limit: 1 }, {} as Request)).resolves.toMatchObject({ items: [], more: false });
    expect(query.mock.calls[3]?.[0]).toContain('(cm.created_at,cm.id)>($2::timestamptz,$3::uuid)');
    expect((query.mock.calls[3]?.[1] as unknown[])[1]).toBe('2026-10-13T00:00:00.000123Z');
  });
});
