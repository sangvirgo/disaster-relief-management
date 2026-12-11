import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import type { ResponseCycleIntent, ResponseCycleIntentClient } from '../src/integrations/response/response-cycle-intent.client';
import { FulfillmentCyclesService } from '../src/fulfillment-cycles/fulfillment-cycles.service';

const requestId = '11111111-1111-4111-8111-111111111111';
const intentId = '22222222-2222-4222-8222-222222222222';
const cycleId = '44444444-4444-4444-8444-444444444444';

function setup(options: {
  intent?: Partial<ResponseCycleIntent>;
  cycleState?: 'OPEN' | 'FROZEN' | 'SEALED';
  sameIntent?: { intent_id: string; cycle_id: string; kind: string; state: string } | null;
  liveIntent?: { intent_id: string; kind: string; state: string } | null;
  readySlip?: boolean;
  grouped?: boolean;
  settlement?: {
    has_open_needs: boolean; has_reserved: boolean; has_delivered: boolean; has_unsettled_issued?: boolean;
    has_supply_activity?: boolean;
    open_estimates?: Array<{ category: string | null; extraction_source: string | null }>;
  };
} = {}) {
  const order: string[] = [];
  const releases: unknown[][] = [];
  const restoredNeeds: unknown[][] = [];
  const audits: unknown[][] = [];
  let slipStatus = 'READY';
  const sqlCalls: string[] = [];
  const commands: Array<{ sql: string; params: unknown[] }> = [];
  const cycle = {
    id: cycleId,
    request_id: requestId,
    work_cycle: 3,

    campaign_id: null,
    state: options.cycleState ?? 'OPEN',
  };
  const responseIntent: ResponseCycleIntent = {
    id: intentId,
    actor_user_id: '33333333-3333-4333-8333-333333333333',
    kind: 'RESOLUTION',
    state: 'PENDING',
    request_id: requestId,
    work_cycle: 3,
    request_status: 'RESOLVING',

    campaign_id: null,
    outcome_basis: 'RESCUE_COMPLETED',
    automatic: false,
    stated_categories: [],
    ...options.intent,
  };
  const manager = {
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      sqlCalls.push(sql);
      commands.push({ sql, params });
      if (sql.includes('SELECT s.id FROM supply_request')) return options.readySlip ? [{ id: 'slip' }] : [];
      if (sql.includes('FROM supply_request s JOIN warehouse')) return [{ id: 'slip', grouped: options.grouped, status: slipStatus, version: slipStatus === 'READY' ? 1 : 2 }];
      if (sql.includes('FROM supply_request_line l JOIN relief_need')) return ['a', 'b'].map(id => ({
        relief_need_id: id, commitment_id: id, unit_scale: 0, request_id: options.grouped && id === 'b' ? 'other' : requestId,
      }));
      if (sql.includes('FROM commitment WHERE id=$1')) return [{ id: params[0], warehouse_id: 'warehouse', item_id: 'water',
        quantity: '4', released_quantity: '1', issued_quantity: '0' }];
      if (sql.includes('SELECT id FROM stock_balance')) return [{ id: 'balance' }];
      if (sql.includes('INSERT INTO stock_movement')) releases.push(params);
      if (sql.includes('INSERT INTO audit_log')) audits.push(params);
      if (sql.includes('SELECT action,reason,before_state,after_state')) return [{
        action: 'NEED_REQUESTED_BY_TEAM', reason: 'supply_request:slip', after_state: { version: 2 },
        before_state: params[0] === 'a' ? { requested_quantity: '5', source: 'ESTIMATED', status: 'OPEN' } : null,
      }];
      if (sql.includes('SELECT requested_quantity::text,version,status FROM relief_need')) return [{ version: 2, status: 'OPEN' }];
      if (sql.includes('FROM relief_need n') && sql.includes('WHERE n.id=$1') && !sql.includes('FOR UPDATE')) return [{ id: params[0], created_at: new Date() }];
      if (sql.includes('UPDATE relief_need')) restoredNeeds.push(params);
      if (sql.includes('INSERT INTO supply_request (')) return [{ id: 'cancelled-part' }];
      if (sql.includes('UPDATE supply_request_target') || sql.includes('UPDATE supply_request_line') || sql.includes('UPDATE supply_request SET version')) return [];
      if (sql.includes('UPDATE supply_request SET')) {
        slipStatus = 'CANCELLED';
        return [];
      }
      if (/relief_need|audit_log|commitment|stock_movement/.test(sql) && !sql.includes('has_open_needs')) return [];
      if (sql.includes('INSERT INTO fulfillment_cycle')) return [];
      if (sql.includes('FROM fulfillment_cycle') && sql.includes('FOR UPDATE')) return [cycle];
      if (sql.includes('FROM cycle_intent') && sql.includes('intent_id=$1')) return options.sameIntent ? [options.sameIntent] : [];
      if (sql.includes('FROM cycle_intent') && sql.includes("state <> 'ABORTED'")) return options.liveIntent ? [options.liveIntent] : [];
      if (sql.includes('has_open_needs')) return [options.settlement ?? {
        has_open_needs: false,
        has_reserved: false,
        has_delivered: true,
      }];
      if (sql.includes('INSERT INTO cycle_intent') || sql.includes('UPDATE fulfillment_cycle') || sql.includes('UPDATE cycle_intent')) return [];
      throw new Error(`Unexpected SQL: ${sql}`);
    }),
  } as unknown as EntityManager;
  const dataSource = {
    transaction: jest.fn(async (operation: (manager: EntityManager) => Promise<unknown>) => {
      order.push('transaction');
      return operation(manager);
    }),
  };
  const response = {
    getIntent: jest.fn(async () => {
      order.push('response-precheck');
      return responseIntent;
    }),
  };
  const service = new FulfillmentCyclesService(
    dataSource as unknown as DataSource,
    response as unknown as ResponseCycleIntentClient,
  );
  return { service, dataSource, response, order, sqlCalls, commands, releases, restoredNeeds, audits };
}

describe('FulfillmentCyclesService', () => {
  it.each([
    { has_open_needs: false, has_reserved: false, has_unsettled_issued: false, route_shortfall: false, ready: true, routedMissionId: undefined },
    { has_open_needs: true, has_reserved: false, has_unsettled_issued: false, route_shortfall: false, ready: false, routedMissionId: undefined },
    { has_open_needs: true, has_reserved: false, has_unsettled_issued: false, route_shortfall: false, ready: false, routedMissionId: intentId },
    { has_open_needs: false, has_reserved: true, has_unsettled_issued: false, route_shortfall: false, ready: false, routedMissionId: undefined },
    { has_open_needs: false, has_reserved: false, has_unsettled_issued: true, route_shortfall: false, ready: false, routedMissionId: undefined },
    { has_open_needs: false, has_reserved: false, has_unsettled_issued: false, route_shortfall: true, ready: false, routedMissionId: intentId },
  ])('reports automatic rescue settlement readiness (%j)', async ({ ready, routedMissionId, ...settlement }) => {
    const dataSource = { query: jest.fn(async (_sql: string, _params: unknown[]) => [{
      has_delivered: false, has_supply_activity: false, open_estimates: [], ...settlement,
    }]) };
    const service = new FulfillmentCyclesService(dataSource as unknown as DataSource, {} as ResponseCycleIntentClient);

    await expect(service.automaticResolutionReadiness(requestId, 3, routedMissionId)).resolves.toEqual({ ready });
    expect(dataSource.query).toHaveBeenCalledWith(expect.stringContaining('l.requested_quantity>l.reserved_quantity'), [requestId, 3, routedMissionId ?? null]);
    expect(dataSource.query.mock.calls[0]?.[0]).toContain("n.source<>'ESTIMATED'");
  });

  it('finishes rescue while preserving unmet aid for operations supply gaps', async () => {
    const { service, sqlCalls } = setup({ settlement: { has_open_needs: true, has_reserved: false, has_delivered: true } });
    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'RESCUE_COMPLETED' })).resolves.toMatchObject({ cycle_state: 'SEALED' });
    expect(sqlCalls.some(sql => /(?:UPDATE|DELETE FROM) relief_need/u.test(sql))).toBe(false);
    expect(sqlCalls.find(sql => sql.includes('has_unsettled_issued'))).toContain('cm.returned_quantity');
  });

  it('blocks automatic rescue closure when an actionable need remains open at the locked seal', async () => {
    const { service } = setup({
      intent: { automatic: true },
      settlement: { has_open_needs: true, has_reserved: false, has_delivered: true },
    });

    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'RESCUE_COMPLETED' }))
      .rejects.toMatchObject({ code: 'CYCLE_NOT_SETTLED', details: { reasons: ['OPEN_NEED'] } });
  });

  it('keeps the reservation and physical settlement guards for rescue closure', async () => {
    for (const settlement of [
      { has_open_needs: true, has_reserved: true, has_delivered: true },
      { has_open_needs: true, has_reserved: false, has_delivered: true, has_unsettled_issued: true },
    ]) {
      const { service } = setup({ settlement });
      await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'RESCUE_COMPLETED' })).rejects.toMatchObject({ code: 'CYCLE_NOT_SETTLED' });
    }
  });
  it('prechecks Response before opening a transaction, then freezes the locked cycle', async () => {
    const { service, order, sqlCalls, dataSource } = setup({ intent: { kind: 'CANCELLATION' } });

    await expect(service.freeze(requestId, 3, { intent_id: intentId })).resolves.toMatchObject({
      intent_id: intentId,
      request_id: requestId,
      work_cycle: 3,
      cycle_state: 'FROZEN',
    });

    expect(order).toEqual(['response-precheck', 'transaction']);
    const cycleLock = sqlCalls.findIndex((sql) => sql.includes('FROM fulfillment_cycle') && sql.includes('FOR UPDATE'));
    const intentRead = sqlCalls.findIndex((sql) => sql.includes('FROM cycle_intent'));
    expect(cycleLock).toBeGreaterThanOrEqual(0);
    expect(intentRead).toBeGreaterThan(cycleLock);
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });

  it('keeps the pickup code and the second SOS reservation on grouped freeze', async () => {
    const { service, releases, restoredNeeds, sqlCalls, commands } = setup({ readySlip: true, grouped: true, intent: { kind: 'CANCELLATION' } });
    await service.freeze(requestId, 3, { intent_id: intentId });
    expect(releases.map(params => params[2])).toEqual(['a']);
    expect(restoredNeeds).toEqual([['a', '5', 'ESTIMATED', 'OPEN']]);
    expect(sqlCalls.some(sql => sql.includes("SET status='CANCELLED'"))).toBe(false);
    expect(commands.find(({ sql }) => sql.includes('UPDATE supply_request_target SET supply_request_id'))?.params)
      .toEqual(['slip', 'cancelled-part', requestId, 3]);
    expect(commands.find(({ sql }) => sql.includes('UPDATE supply_request_line SET supply_request_id'))?.params)
      .toEqual(['slip', 'cancelled-part', ['a']]);
    expect(commands.some(({ sql }) => sql.startsWith('UPDATE supply_request SET') && sql.includes('pickup_code'))).toBe(false);
  });

  it.each([
    { name: 'external team with no app supply activity', category: 'WATER', extraction_source: 'DEFAULT_BUNDLE', has_supply_activity: false, stated_categories: ['WATER'] as const, ready: true },
    { name: 'stated water left open after rice delivery in an app supply cycle', category: 'WATER', extraction_source: 'DEFAULT_BUNDLE', has_supply_activity: true, stated_categories: ['WATER'] as const, ready: false },
    { name: 'unstated blanket forecast after rice delivery', category: 'BLANKET', extraction_source: 'DEFAULT_BUNDLE', has_supply_activity: true, stated_categories: ['WATER', 'FOOD'] as const, ready: true },
  ])('only blocks the matching prefilled estimate: $name', async ({ category, extraction_source, has_supply_activity, stated_categories, ready }) => {
    const query = jest.fn(async () => [{
      has_open_needs: false, has_delivered: true, has_reserved: false, has_unsettled_issued: false, route_shortfall: false,
      has_supply_activity, open_estimates: [{ category, extraction_source, status: 'OPEN' }],
    }]);
    const readiness = new FulfillmentCyclesService({ query } as unknown as DataSource, {} as ResponseCycleIntentClient);
    await expect(readiness.automaticResolutionReadiness(requestId, 3, intentId, stated_categories)).resolves.toEqual({ ready });
    expect(query).toHaveBeenCalledWith(expect.any(String), [requestId, 3, intentId]);
  });

  it('rechecks a stated open estimate under the cycle lock but allows an unstated forecast', async () => {
    const settlement = {
      has_open_needs: false, has_supply_activity: true,
      open_estimates: [{ category: 'WATER', extraction_source: 'DEFAULT_BUNDLE', status: 'OPEN' }], has_delivered: true, has_reserved: false,
    };
    const { service } = setup({ intent: { automatic: true, stated_categories: ['WATER'] }, settlement });
    const dto = { intent_id: intentId, outcome_basis: 'RESCUE_COMPLETED' as const };
    await expect(service.seal(requestId, 3, dto)).rejects.toMatchObject({ code: 'CYCLE_NOT_SETTLED' });
    await expect(setup({ intent: { automatic: true, stated_categories: ['WATER'] }, settlement: {
      ...settlement, open_estimates: [{ category: 'BLANKET', extraction_source: 'DEFAULT_BUNDLE', status: 'OPEN' }],
    } }).service.seal(requestId, 3, dto)).resolves.toMatchObject({ cycle_state: 'SEALED' });
  });

  it('voids a shared READY slip on SOS freeze and releases each unissued reservation', async () => {
    const { service, sqlCalls, releases, restoredNeeds, audits } = setup({ readySlip: true, intent: { kind: 'CANCELLATION' } });
    await expect(service.freeze(requestId, 3, { intent_id: intentId })).resolves.toMatchObject({ cycle_state: 'FROZEN' });
    expect(sqlCalls.find(sql => sql.includes('SELECT s.id FROM supply_request'))).toContain('supply_request_target');
    expect(sqlCalls.some(sql => sql.includes("UPDATE supply_request SET status='CANCELLED'"))).toBe(true);
    expect(restoredNeeds).toEqual([['a', '5', 'ESTIMATED', 'OPEN'], ['b']]);
    const audit = audits.find(params => params[1] === 'SUPPLY_REQUEST_CANCELLED' && params[2] === 'slip');
    expect(JSON.parse(String(audit?.[3]))).toMatchObject({ status: 'READY', version: 1 });
    expect(JSON.parse(String(audit?.[4]))).toMatchObject({ status: 'CANCELLED', version: 2 });
    expect(releases.map(params => params.slice(0, 4))).toEqual([
      ['balance', '3', 'a', 'SUPPLY_RELEASE:slip:a'],
      ['balance', '3', 'b', 'SUPPLY_RELEASE:slip:b'],
    ]);
  });

  it('seals a settled cycle when the request basis exactly matches Response', async () => {
    const { service, sqlCalls } = setup();

    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'RESCUE_COMPLETED' }))
      .resolves.toMatchObject({ cycle_state: 'SEALED' });

    expect(sqlCalls.some((sql) => sql.includes('INSERT INTO cycle_intent'))).toBe(true);
    expect(sqlCalls.some((sql) => sql.includes('UPDATE fulfillment_cycle'))).toBe(true);
  });

  it('rejects an outcome basis that differs from Response before opening a transaction', async () => {
    const { service, dataSource } = setup();

    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'SUPPLY_ONLY' }))
      .rejects.toMatchObject({ code: 'STATE_TRANSITION_INVALID', status: 409 });
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('requires delivered aid and fully settled needs for SUPPLY_ONLY', async () => {
    const { service } = setup({
      intent: { outcome_basis: 'SUPPLY_ONLY' },
      settlement: { has_open_needs: false, has_reserved: false, has_delivered: false },
    });

    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'SUPPLY_ONLY' }))
      .rejects.toMatchObject({ code: 'CYCLE_NOT_SETTLED', status: 409 });
  });

  it('reports open needs and reservations as seal blockers for supply-only closure', async () => {
    const blockers = [
      { settlement: { has_open_needs: true, has_reserved: false, has_delivered: true }, reason: 'OPEN_NEED' },
      { settlement: { has_open_needs: false, has_reserved: true, has_delivered: true }, reason: 'RESERVED_QUANTITY' },
    ] as const;

    for (const blocker of blockers) {
      const { service } = setup({ intent: { outcome_basis: 'SUPPLY_ONLY' }, settlement: blocker.settlement });
      await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'SUPPLY_ONLY' }))
        .rejects.toMatchObject({ code: 'CYCLE_NOT_SETTLED', status: 409, details: { reasons: [blocker.reason] } });
    }
  });

  it('requires zero delivered and reserved quantities for NO_ACTION_REQUIRED', async () => {
    const { service } = setup({
      intent: { outcome_basis: 'NO_ACTION_REQUIRED' },
      settlement: { has_open_needs: false, has_reserved: false, has_delivered: true },
    });

    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'NO_ACTION_REQUIRED' }))
      .rejects.toMatchObject({ code: 'CYCLE_NOT_SETTLED', status: 409 });
  });

  it('rejects reservations for NO_ACTION_REQUIRED even when there is no delivery', async () => {
    const { service } = setup({
      intent: { outcome_basis: 'NO_ACTION_REQUIRED' },
      settlement: { has_open_needs: false, has_reserved: true, has_delivered: false },
    });

    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'NO_ACTION_REQUIRED' }))
      .rejects.toMatchObject({ code: 'CYCLE_NOT_SETTLED', status: 409, details: { reasons: ['RESERVED_QUANTITY'] } });
  });

  it('records a durable abort tombstone for an unbound open cycle', async () => {
    const { service, sqlCalls } = setup({
      intent: { kind: 'RESOLUTION', state: 'ABORTING', request_status: 'CANCELLING' },
    });

    await expect(service.unseal(requestId, 3, { intent_id: intentId })).resolves.toMatchObject({ cycle_state: 'OPEN' });
    expect(sqlCalls.some((sql) => sql.includes('INSERT INTO cycle_intent'))).toBe(true);
    expect(sqlCalls.some((sql) => sql.includes('UPDATE fulfillment_cycle'))).toBe(false);
  });

  it('aborts only the exact live freeze binding and reopens its cycle', async () => {
    const { service, sqlCalls } = setup({
      intent: { kind: 'CANCELLATION', state: 'ABORTING', request_status: 'CANCELLING' },
      sameIntent: { intent_id: intentId, cycle_id: cycleId, kind: 'CANCELLATION', state: 'FROZEN' },
      liveIntent: { intent_id: intentId, kind: 'CANCELLATION', state: 'FROZEN' },
      cycleState: 'FROZEN',
    });

    await expect(service.unseal(requestId, 3, { intent_id: intentId })).resolves.toMatchObject({ cycle_state: 'OPEN' });
    expect(sqlCalls.some((sql) => sql.includes("UPDATE cycle_intent SET state='ABORTED'"))).toBe(true);
    expect(sqlCalls.some((sql) => sql.includes("UPDATE fulfillment_cycle SET state='OPEN'"))).toBe(true);
  });

  it('rejects a stale unseal when another intent currently owns the cycle', async () => {
    const { service } = setup({
      intent: { state: 'ABORTING', request_status: 'CANCELLING' },
      liveIntent: { intent_id: '55555555-5555-4555-8555-555555555555', kind: 'RESOLUTION', state: 'SEALED' },
      cycleState: 'SEALED',
    });

    await expect(service.unseal(requestId, 3, { intent_id: intentId }))
      .rejects.toMatchObject({ code: 'STATE_TRANSITION_INVALID', status: 409 });
  });

  it('replays an exact live seal binding without adding another intent row', async () => {
    const { service, sqlCalls } = setup({
      sameIntent: { intent_id: intentId, cycle_id: cycleId, kind: 'RESOLUTION', state: 'SEALED' },
      liveIntent: { intent_id: intentId, kind: 'RESOLUTION', state: 'SEALED' },
      cycleState: 'SEALED',
    });

    await expect(service.seal(requestId, 3, { intent_id: intentId, outcome_basis: 'RESCUE_COMPLETED' }))
      .resolves.toMatchObject({ cycle_state: 'SEALED' });
    expect(sqlCalls.some((sql) => sql.includes('INSERT INTO cycle_intent'))).toBe(false);
  });

  it('rejects a mismatched Response request before touching Logistics', async () => {
    const { service, dataSource } = setup({ intent: { request_id: '66666666-6666-4666-8666-666666666666' } });

    await expect(service.freeze(requestId, 3, { intent_id: intentId }))
      .rejects.toMatchObject({ code: 'STATE_TRANSITION_INVALID', status: 409 });
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects unseal after Response has already resolved or closed the request', async () => {
    const { service, dataSource } = setup({ intent: { state: 'ABORTING', request_status: 'RESOLVED' } });

    await expect(service.unseal(requestId, 3, { intent_id: intentId }))
      .rejects.toMatchObject({ code: 'STATE_TRANSITION_INVALID', status: 409 });
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects a late freeze when its durable intent has an ABORTED tombstone', async () => {
    const { service } = setup({
      intent: { kind: 'CANCELLATION' },
      sameIntent: { intent_id: intentId, cycle_id: cycleId, kind: 'CANCELLATION', state: 'ABORTED' },
    });

    await expect(service.freeze(requestId, 3, { intent_id: intentId }))
      .rejects.toMatchObject({ code: 'STATE_TRANSITION_INVALID', status: 409 });
  });
});
