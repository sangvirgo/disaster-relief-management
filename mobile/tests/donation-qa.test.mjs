import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDonationQuantity, normalizeDonationQuantity } from '../src/features/donation/donationQuantity.ts';
import { buildDisputeRecountLines } from '../src/features/reviewer/disputeRecount.ts';
import { countResult } from '../src/features/reviewer/countResult.ts';
import { intakeAccess } from '../src/features/reviewer/intakeAccess.ts';

test('UC-12 intake and review stay separate across campaigns', () => {
  const manager = { role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' };
  const reviewer = { role_code: 'REVIEWER', scope_type: 'CAMPAIGN', campaign_id: 'a' };
  assert.deepEqual(intakeAccess([manager]), { canCount: true, canReview: false });
  assert.deepEqual(intakeAccess([manager, reviewer], 'a'), { canCount: true, canReview: true });
  assert.deepEqual(intakeAccess([manager, reviewer], 'b'), { canCount: true, canReview: false });
  assert.equal(intakeAccess([reviewer], null).canCount, false);
  assert.equal(intakeAccess([reviewer]).canReview, true);
  assert.equal(intakeAccess([{ role_code: 'WAREHOUSE_STAFF', scope_type: 'WAREHOUSE' }]).canCount, false);
  assert.equal(intakeAccess([{ ...manager, scope_type: 'CAMPAIGN', campaign_id: 'a' }], 'b').canCount, false);
});

test('POSTED with held goods only does not claim stock was credited', () => {
  const held = { accepted_quantity: '0.000', held_quantity: '5' };
  const accepted = { accepted_quantity: '0.001', held_quantity: '0' };
  assert.match(countResult('POSTED', false, [held]).message, /Không có hàng nhập kho/);
  assert.match(countResult('POSTED', false, [held, accepted]).message, /Hàng tạm giữ chưa/);
  assert.match(countResult('POSTED', true, [accepted]).title, /nhập bổ sung/);
  assert.match(countResult('REJECTED', false, []).title, /từ chối/);
  assert.doesNotMatch(countResult('PENDING_REVIEW', false, [accepted]).title, /nhập kho/);
});

test('donation quantities keep the exact value and remove database padding', () => {
  assert.equal(normalizeDonationQuantity('10.000'), '10');
  assert.equal(formatDonationQuantity('10.000'), '10');
  assert.equal(normalizeDonationQuantity('10,125'), '10.125');
  assert.equal(formatDonationQuantity('10.125'), '10,125');
  assert.equal(formatDonationQuantity('10000.000'), '10.000');
});

test('a dispute recount retains extra items and hides previous quantities', () => {
  const lines = buildDisputeRecountLines([
    { item_id: 'water', item_name: 'Nước', unit_name: 'chai', unit_scale: 0, declared_quantity: '10.000', accepted_quantity: '10.000' },
    { item_id: 'rice', item_name: 'Gạo', unit_name: 'kg', unit_scale: 3, accepted_quantity: '2.500', condition_note: 'Ghi chú cũ' },
  ]);
  assert.deepEqual(lines.map(line => line.item_id), ['water', 'rice']);
  assert.equal(lines[1].unit_scale, 3);
  for (const line of lines) {
    assert.equal(line.declared_quantity, null);
    assert.equal(line.counted_quantity, '');
    assert.equal(line.accepted_quantity, '');
    assert.equal(line.condition_note, '');
  }
});
