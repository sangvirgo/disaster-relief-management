type ReviewContext = {
  page: string;
  isDispute: boolean;
  status: string;
  canReview: boolean;
  hasReview: boolean;
  isOwnCount: boolean;
  isCountAuthor: boolean;
};

/** Receipt actions follow the selected record, regardless of the inbox list filter. */
export function receiptReviewState(context: ReviewContext) {
  const isReceiptReview = context.page === 'review' && !context.isDispute;
  const pending = context.status === 'PENDING_REVIEW' && !context.hasReview;
  const countedBefore = context.isOwnCount || context.isCountAuthor;
  return {
    canConfirm: isReceiptReview && pending && context.canReview && !countedBefore,
    showCountResult: !pending || context.isOwnCount,
    awaitingOtherCounter: isReceiptReview && pending && countedBefore,
  };
}
