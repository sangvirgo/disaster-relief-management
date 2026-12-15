import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receiptReviewState } from '../src/features/operations/receiptReviewState.ts';

const secondCounter = { page: 'review', isDispute: false, status: 'PENDING_REVIEW', canReview: true,
  hasReview: false, isOwnCount: false, isCountAuthor: false };

test('a receipt opened from the combined inbox offers blind second counting without first-count results', () => {
  assert.deepEqual(receiptReviewState(secondCounter), {
    canConfirm: true, showCountResult: false, awaitingOtherCounter: false,
  });
});

test('the current counter sees their result but cannot confirm it independently', () => {
  assert.deepEqual(receiptReviewState({ ...secondCounter, isOwnCount: true, isCountAuthor: true }), {
    canConfirm: false, showCountResult: true, awaitingOtherCounter: true,
  });
});

test('a prior revision author cannot review a later revision or see its blind quantities', () => {
  assert.deepEqual(receiptReviewState({ ...secondCounter, isCountAuthor: true }), {
    canConfirm: false, showCountResult: false, awaitingOtherCounter: true,
  });
});

test('disputes, intake views and readers without review permission never offer confirmation', () => {
  for (const change of [{ isDispute: true }, { page: 'intake' }, { canReview: false }]) {
    assert.equal(receiptReviewState({ ...secondCounter, ...change }).canConfirm, false);
  }
});

test('reviewed or terminal receipts show results and cannot submit another confirmation', () => {
  for (const change of [{ hasReview: true }, { status: 'APPROVED' }, { status: 'POSTED' }, { status: 'REJECTED' }]) {
    const state = receiptReviewState({ ...secondCounter, ...change });
    assert.equal(state.canConfirm, false);
    assert.equal(state.showCountResult, true);
  }
});
