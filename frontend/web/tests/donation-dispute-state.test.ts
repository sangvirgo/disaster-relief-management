import { test } from 'node:test';
import assert from 'node:assert/strict';
import { donationDisputeView } from '../src/features/operations/donationDisputeState.ts';

test('the reviewer who allowed a recount sees why they cannot perform it and no resolved-result text', () => {
  const view = donationDisputeView({
    status: 'RECOUNT_ALLOWED',
    canReview: true,
    recountAllowedByCurrentUser: true,
    resolutionNote: 'Đã xem xét khiếu nại và xử lý theo kết quả kiểm đếm.',
  });

  assert.deepEqual(view, {
    showRecountForm: false,
    showRecountBlockedNotice: true,
    resolutionNoteLabel: 'Ghi chú cho lần đếm lại',
    resolutionNote: 'Đã cho phép đếm lại; đang chờ một người độc lập thực hiện.',
  });
});

test('an independent reviewer can recount while the dispute is waiting for a recount', () => {
  const view = donationDisputeView({
    status: 'RECOUNT_ALLOWED',
    canReview: true,
    recountAllowedByCurrentUser: false,
    resolutionNote: 'Cho phép đếm lại một lần.',
  });

  assert.equal(view.showRecountForm, true);
  assert.equal(view.showRecountBlockedNotice, false);
  assert.equal(view.resolutionNoteLabel, 'Ghi chú cho lần đếm lại');
  assert.equal(view.resolutionNote, 'Cho phép đếm lại một lần.');
});
