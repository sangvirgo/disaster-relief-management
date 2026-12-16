import { jest } from '@jest/globals';
import { DonationReceiptsService } from '../src/receipts/donation-receipts.service';

const disputeId = '66666666-6666-4666-8666-666666666666';
const deliveryId = '44444444-4444-4444-8444-444444444444';
const itemId = '33333333-3333-4333-8333-333333333333';
const reviewerId = 'reviewer-allow';

test('an independent reviewer who allowed a recount can also perform the recount', async () => {
  const executedSql: Array<{ sql: string; params: unknown[] }> = [];
  const queryImpl = async (sql: string, params: unknown[] = []) => {
    executedSql.push({ sql, params });
    if (sql.includes('FROM donation_dispute dis JOIN donation_delivery')) {
      return [{ id: disputeId, status: 'RECOUNT_ALLOWED', delivery_id: deliveryId, campaign_id: null, donor_user_id: null }];
    }
    if (sql.includes('SELECT i.id,u.scale')) return [{ id: itemId, scale: 0 }];
    if (sql.includes('AS involved')) return [{ involved: false }];
    if (sql.includes('SELECT recount_allowed_by_user_id')) return [{ recount_allowed_by_user_id: reviewerId }];
    if (sql.includes('SELECT id FROM donation_receipt WHERE delivery_id=$1')) return [{ id: receiptId }];
    if (sql.includes('SELECT max(revision)::int AS revision FROM receipt_count')) return [{ revision: 1 }];
    if (sql.includes('FROM receipt_count_line rcl JOIN item i')) {
      return [{
        item_id: itemId, counted_quantity: '1', accepted_quantity: '1', held_quantity: '0', rejected_quantity: '0',
        expiry_date: null, condition_note: null, unit_scale: 0, declared_quantity: null, has_count_line: true,
      }];
    }
    if (sql.includes('UPDATE donation_dispute SET status=\'RESOLVED\'')) {
      return [[{
        id: disputeId, status: 'RESOLVED', delivery_id: deliveryId, resolution_note: params[1],
        opened_at: '2026-12-16T01:00:00.000Z', resolved_at: '2026-12-16T02:00:00.000Z', recount_matched: true,
      }], 1];
    }
    return [];
  };
  const dataSource = { query: jest.fn(queryImpl) };
  const manager = { query: jest.fn(queryImpl) };
  const idempotency = {
    execute: async (_source: unknown, options: { execute: (m: never) => Promise<unknown> }) => ({
      replay: false,
      value: (await options.execute(manager as never) as { value: unknown }).value,
    }),
  };
  const sessions = { require: jest.fn(async () => ({ userId: reviewerId, grants: [{ role_code: 'REVIEWER', scope_type: 'SYSTEM' }] })) };
  const service = new DonationReceiptsService(dataSource as never, idempotency as never, sessions as never);

  const result = await service.recountDispute(disputeId, {
    lines: [{ item_id: itemId, counted_quantity: '1', accepted_quantity: '1', held_quantity: '0', rejected_quantity: '0' }],
  }, { idempotencyKey: 'recount-test' } as never);

  expect((result.value as { status: string; recount_matched: boolean }).status).toBe('RESOLVED');
  expect((result.value as { status: string; recount_matched: boolean }).recount_matched).toBe(true);
});

const receiptId = '55555555-5555-4555-8555-555555555555';
const warehouseId = '77777777-7777-4777-8777-777777777777';
const balanceId = '88888888-8888-4888-8888-888888888888';
const donorId = '99999999-9999-4999-8999-999999999999';
const staffId = '11111111-1111-4111-8111-111111111111';

function receiptRow(status: string, version = 1) {
  return {
    id: receiptId,
    delivery_id: deliveryId,
    warehouse_id: warehouseId,
    version,
    delivery_status: status,
    donor_user_id: donorId,
    campaign_id: null,
    drive_id: '22222222-2222-4222-8222-222222222222',
    created_at: '2026-12-16T01:00:00.000Z',
    public_code: 'DON00001',
    donor_name: 'Nguyễn Văn A',
    donor_phone: '0901234567',
    drive_title: 'Đợt quyên góp',
    warehouse_name: 'Kho trung tâm',
    count_revision: 1,
    declaration_revision: 1,
    count_note: null,
  };
}

test('single-person recordCount posts accepted goods to stock and marks delivery POSTED immediately', async () => {
  const executedSql: Array<{ sql: string; params: unknown[] }> = [];
  let currentStatus = 'COUNTING';
  const queryImpl = async (sql: string, params: unknown[] = []) => {
    executedSql.push({ sql, params });
    if (sql.includes('FROM donation_receipt r JOIN donation_delivery dd')) {
      return [receiptRow(currentStatus, 1)];
    }
    if (sql.includes('SELECT i.id,u.scale')) return [{ id: itemId, scale: 0 }];
    if (sql.includes('SELECT COALESCE(max(revision),0)::int AS revision FROM receipt_count')) return [{ revision: 0 }];
    if (sql.includes('SELECT max(revision)::int AS declaration FROM donation_declaration')) return [{ declaration: 1 }];
    if (sql.includes('SELECT id,item_id FROM stock_balance')) return [{ id: balanceId, item_id: itemId }];
    if (sql.includes('UPDATE donation_delivery SET status=$2')) {
      currentStatus = String(params[1]);
      return [];
    }
    if (sql.includes('UPDATE donation_receipt SET version=version+1')) return [{ version: 2 }];
    if (sql.includes('WITH current_declaration AS')) {
      return [{
        item_id: itemId, item_name: 'Nước uống', unit_code: 'THUNG', unit_name: 'thùng', unit_scale: 0,
        declared_quantity: '10', counted_quantity: '10', accepted_quantity: '10', held_quantity: '0', rejected_quantity: '0',
        condition_note: null, expiry_date: null, has_count_line: true,
      }];
    }
    return [];
  };
  const dataSource = { query: jest.fn(queryImpl) };
  const manager = { query: jest.fn(queryImpl) };
  const idempotency = {
    execute: async (_source: unknown, options: { execute: (m: never) => Promise<unknown> }) => ({
      replay: false,
      value: (await options.execute(manager as never) as { value: unknown }).value,
    }),
  };
  const sessions = {
    require: jest.fn(async () => ({ userId: staffId, grants: [{ role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' }] })),
  };
  const service = new DonationReceiptsService(dataSource as never, idempotency as never, sessions as never);

  const result = await service.recordCount(receiptId, {
    expected_version: 1,
    lines: [{ item_id: itemId, counted_quantity: '10', accepted_quantity: '10', held_quantity: '0', rejected_quantity: '0' }],
  }, { idempotencyKey: 'count-post-1' } as never);

  expect((result.value as { delivery: { status: string } }).delivery.status).toBe('POSTED');
  const movementInsert = executedSql.find((entry) => entry.sql.includes('INSERT INTO stock_movement'));
  expect(movementInsert).toBeDefined();
  expect(movementInsert?.params).toEqual([balanceId, 'RECEIPT', '10', receiptId, `RCPT:${receiptId}:${itemId}`, staffId, null]);
});

test('single-person recordCount marks delivery REJECTED without stock movement when 100% rejected', async () => {
  const executedSql: Array<{ sql: string; params: unknown[] }> = [];
  let currentStatus = 'COUNTING';
  const queryImpl = async (sql: string, params: unknown[] = []) => {
    executedSql.push({ sql, params });
    if (sql.includes('FROM donation_receipt r JOIN donation_delivery dd')) return [receiptRow(currentStatus, 1)];
    if (sql.includes('SELECT i.id,u.scale')) return [{ id: itemId, scale: 0 }];
    if (sql.includes('SELECT COALESCE(max(revision),0)::int AS revision FROM receipt_count')) return [{ revision: 0 }];
    if (sql.includes('SELECT max(revision)::int AS declaration FROM donation_declaration')) return [{ declaration: 1 }];
    if (sql.includes('UPDATE donation_delivery SET status=$2')) {
      currentStatus = String(params[1]);
      return [];
    }
    if (sql.includes('UPDATE donation_receipt SET version=version+1')) return [{ version: 2 }];
    return [];
  };
  const dataSource = { query: jest.fn(queryImpl) };
  const manager = { query: jest.fn(queryImpl) };
  const idempotency = {
    execute: async (_source: unknown, options: { execute: (m: never) => Promise<unknown> }) => ({
      replay: false,
      value: (await options.execute(manager as never) as { value: unknown }).value,
    }),
  };
  const sessions = {
    require: jest.fn(async () => ({ userId: staffId, grants: [{ role_code: 'REVIEWER', scope_type: 'SYSTEM' }] })),
  };
  const service = new DonationReceiptsService(dataSource as never, idempotency as never, sessions as never);

  const result = await service.recordCount(receiptId, {
    expected_version: 1,
    lines: [{
      item_id: itemId, counted_quantity: '5', accepted_quantity: '0', held_quantity: '0', rejected_quantity: '5',
      condition_note: 'Bao bì rách ẩm mốc',
    }],
  }, { idempotencyKey: 'count-reject-1' } as never);

  expect((result.value as { delivery: { status: string } }).delivery.status).toBe('REJECTED');
  expect(executedSql.some((entry) => entry.sql.includes('INSERT INTO stock_movement'))).toBe(false);
});

test('single-person held-release count on POSTED receipt posts RECEIPT_HELD_RELEASE delta immediately', async () => {
  const executedSql: Array<{ sql: string; params: unknown[] }> = [];
  const queryImpl = async (sql: string, params: unknown[] = []) => {
    executedSql.push({ sql, params });
    if (sql.includes('FROM donation_receipt r JOIN donation_delivery dd')) return [receiptRow('POSTED', 2)];
    if (sql.includes('SELECT i.id,u.scale')) return [{ id: itemId, scale: 0 }];
    if (sql.includes('SELECT COALESCE(max(revision),0)::int AS revision FROM receipt_count')) return [{ revision: 1 }];
    if (sql.includes('FROM receipt_count_line rcl JOIN item i')) {
      return [{
        item_id: itemId, counted_quantity: '10', accepted_quantity: '6', held_quantity: '4', rejected_quantity: '0',
        expiry_date: null, condition_note: 'Chờ kiểm tra', unit_scale: 0, declared_quantity: null, has_count_line: true,
      }];
    }
    if (sql.includes("movement_type IN ('RECEIPT','RECEIPT_HELD_RELEASE')")) {
      return [{ item_id: itemId, quantity: '6' }];
    }
    if (sql.includes('SELECT id,item_id FROM stock_balance')) return [{ id: balanceId, item_id: itemId }];
    if (sql.includes('UPDATE donation_receipt SET version=version+1')) return [{ version: 3 }];
    return [];
  };
  const dataSource = { query: jest.fn(queryImpl) };
  const manager = { query: jest.fn(queryImpl) };
  const idempotency = {
    execute: async (_source: unknown, options: { execute: (m: never) => Promise<unknown> }) => ({
      replay: false,
      value: (await options.execute(manager as never) as { value: unknown }).value,
    }),
  };
  const sessions = {
    require: jest.fn(async () => ({ userId: staffId, grants: [{ role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' }] })),
  };
  const service = new DonationReceiptsService(dataSource as never, idempotency as never, sessions as never);

  await service.recordCount(receiptId, {
    expected_version: 2,
    note: 'Đã kiểm tra đạt yêu cầu',
    lines: [{
      item_id: itemId, counted_quantity: '10', accepted_quantity: '9', held_quantity: '1', rejected_quantity: '0',
      condition_note: 'Còn 1 thùng chờ xử lý',
    }],
  }, { idempotencyKey: 'count-held-release-1' } as never);

  const movementInsert = executedSql.find((entry) => entry.sql.includes('INSERT INTO stock_movement'));
  expect(movementInsert).toBeDefined();
  expect(movementInsert?.params).toEqual([
    balanceId, 'RECEIPT_HELD_RELEASE', '3', receiptId, `RCPT_HELD:${receiptId}:2:${itemId}`, staffId, 'Đã kiểm tra đạt yêu cầu',
  ]);
});
