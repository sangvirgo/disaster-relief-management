const LEGACY_RECOUNT_NOTE = 'Đã xem xét khiếu nại và xử lý theo kết quả kiểm đếm.';
const PENDING_RECOUNT_NOTE = 'Đã cho phép đếm lại; đang chờ một người độc lập thực hiện.';

export function donationDisputeView(input: {
  status: string;
  canReview: boolean;
  recountAllowedByCurrentUser: boolean;
  resolutionNote?: string | null;
}) {
  const recountAllowed = input.status === 'RECOUNT_ALLOWED';
  const note = input.resolutionNote || '';
  return {
    showRecountForm: recountAllowed && input.canReview && !input.recountAllowedByCurrentUser,
    showRecountBlockedNotice: recountAllowed && input.canReview && input.recountAllowedByCurrentUser,
    resolutionNoteLabel: recountAllowed ? 'Ghi chú cho lần đếm lại' : 'Kết quả đã xử lý',
    resolutionNote: recountAllowed && note === LEGACY_RECOUNT_NOTE ? PENDING_RECOUNT_NOTE : note,
  };
}
