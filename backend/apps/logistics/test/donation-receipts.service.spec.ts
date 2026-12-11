import { jest } from '@jest/globals';
import { DonationReceiptsService } from '../src/receipts/donation-receipts.service';

const disputeId = '66666666-6666-4666-8666-666666666666';
const deliveryId = '44444444-4444-4444-8444-444444444444';
const itemId = '33333333-3333-4333-8333-333333333333';
const reviewerId = 'reviewer-allow';
const independentReviewerMessage = 'Bạn đã cho phép kiểm đếm lại nên không thể tự thực hiện lượt đếm này. Vui lòng nhờ một người độc lập khác.';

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
