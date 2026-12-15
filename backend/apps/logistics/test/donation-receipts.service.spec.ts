import { jest } from '@jest/globals';
import { DonationReceiptsService } from '../src/receipts/donation-receipts.service';

const disputeId = '66666666-6666-4666-8666-666666666666';
const deliveryId = '44444444-4444-4444-8444-444444444444';
const itemId = '33333333-3333-4333-8333-333333333333';
const reviewerId = 'reviewer-allow';
const independentReviewerMessage = 'Bạn đã cho phép kiểm đếm lại nên không thể tự thực hiện lượt đếm này. Vui lòng nhờ một người độc lập khác.';
const receiptId = '55555555-5555-4555-8555-555555555555';
const warehouseId = '22222222-2222-4222-8222-222222222222';
const countedLine = {
  item_id: itemId, counted_quantity: '3', accepted_quantity: '2', held_quantity: '1', rejected_quantity: '0',
  condition_note: 'Một chai bị móp, cần kiểm tra.',
};

test.each([
  ['REVIEWER', 'COUNTING', 'POSTED', true],
  ['REVIEWER', 'PENDING_REVIEW', 'POSTED', true],
  ['OPERATIONS_MANAGER', 'COUNTING', 'PENDING_REVIEW', false],
  ['REVIEWER', 'POSTED', 'POSTED', false],
] as const)('%s saving a %s receipt returns %s (direct post: %s)', async (role, initialStatus, expectedStatus, posts) => {
  let deliveryStatus: string = initialStatus;
  const line = { ...countedLine, declared_quantity: '3', has_count_line: true, unit_scale: 0 };
  const query = jest.fn(async (sql: string, values: unknown[] = []) => {
    if (sql.includes('SELECT i.id,u.scale')) return [{ id: itemId, scale: 0 }];
    if (sql.includes('COALESCE(max(revision)')) return [{ revision: Number(initialStatus !== 'COUNTING') }];
    if (sql.includes('AS count,')) return [{ count: 1, declaration: 1 }];
    if (sql.includes('FROM donation_receipt r JOIN donation_delivery')) return [{
      id: receiptId, delivery_id: deliveryId, warehouse_id: warehouseId, version: sql.includes('r.created_at') ? 3 : 2,
      warehouse_name: 'Kho', delivery_status: deliveryStatus, campaign_id: null, donor_user_id: 'donor',
      created_at: new Date(), count_revision: 1, declaration_revision: 1, posted_on_count: posts,
    }];
    if (sql.includes('FROM receipt_count_line rcl')) {
      return [sql.includes('rcl.counted_quantity') ? { ...line, accepted_quantity: '1', held_quantity: '2' } : line];
    }
    if (sql.includes('WITH current_declaration')) return [line];
    if (sql.includes('SELECT id,item_id FROM stock_balance')) return [{ id: 'balance', item_id: itemId }];
    if (sql.includes('UPDATE donation_receipt SET version')) return [{ version: 3 }];
    if (sql.includes('UPDATE donation_delivery SET status')) deliveryStatus = String(values[1]);
    return [];
  });
  const manager = { query };
  const idempotency = {
    execute: async (_source: unknown, options: { execute: (tx: never) => Promise<unknown> }) => options.execute(manager as never),
  };
  const sessions = { require: async () => ({ userId: reviewerId, grants: [{ role_code: role, scope_type: 'SYSTEM' }] }) };
  const service = new DonationReceiptsService(manager as never, idempotency as never, sessions as never);

  await expect(service.recordCount(receiptId, {
    expected_version: 2, lines: [countedLine],
  }, { idempotencyKey: 'count-test' } as never)).resolves.toMatchObject({
    value: { delivery: { status: expectedStatus }, count: { posted_on_count: posts } },
  });
  expect(query.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO receipt_count '))?.[1]?.[4]).toBe(posts);
  const movements = query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO stock_movement'));
  expect(movements).toHaveLength(Number(posts));
  if (posts) {
    expect(movements[0]?.[1]).toEqual(['balance', 'RECEIPT', '2', receiptId, `RCPT:${receiptId}:${itemId}`, reviewerId, null]);
    const notice = query.mock.calls.find(([sql, values]) => sql.includes('INSERT INTO notice') && values?.[3] === 'DONATION_RECEIPT_POSTED');
    expect(notice?.[1]?.[4]).toContain('Hàng quyên góp đã được ghi nhận vào kho.');
  }
});

test('the reviewer who allowed a recount receives the specific conflict explanation', async () => {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('FROM donation_dispute dis JOIN donation_delivery')) {
      return [{ id: disputeId, status: 'RECOUNT_ALLOWED', delivery_id: deliveryId, campaign_id: null, donor_user_id: null }];
    }
    if (sql.includes('SELECT i.id,u.scale')) return [{ id: itemId, scale: 0 }];
    if (sql.includes('AS involved')) return [{ involved: false }];
    if (sql.includes('SELECT recount_allowed_by_user_id')) return [{ recount_allowed_by_user_id: reviewerId }];
    return [];
  });
  const dataSource = { query };
  const manager = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('FROM donation_dispute dis JOIN donation_delivery')) {
        return [{ id: disputeId, status: 'RECOUNT_ALLOWED', delivery_id: deliveryId, campaign_id: null, donor_user_id: null }];
      }
      if (sql.includes('AS involved')) return [{ involved: false }];
      if (sql.includes('SELECT recount_allowed_by_user_id')) return [{ recount_allowed_by_user_id: reviewerId }];
      return [];
    }),
  };
  const idempotency = {
    execute: async (_source: unknown, options: { execute: (manager: never) => Promise<unknown> }) => options.execute(manager as never),
  };
  const sessions = { require: jest.fn(async () => ({ userId: reviewerId, grants: [{ role_code: 'REVIEWER', scope_type: 'SYSTEM' }] })) };
  const service = new DonationReceiptsService(dataSource as never, idempotency as never, sessions as never);

  await expect(service.recountDispute(disputeId, {
    lines: [{ item_id: itemId, counted_quantity: '1', accepted_quantity: '1', held_quantity: '0', rejected_quantity: '0' }],
  }, { idempotencyKey: 'recount-test' } as never)).rejects.toMatchObject({
    code: 'DISPUTE_CONFLICT_OF_INTEREST',
    status: 403,
    userMessage: independentReviewerMessage,
  });
});
