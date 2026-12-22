/** Reminder shown while a rescue-only SOS can still be corrected. It never changes the selected need. */
export function supplyHint(terms: string[] | undefined, need: string | undefined): string {
  if (!terms?.length || need !== 'RESCUE') return '';
  return `Mô tả có nhắc cần ${terms.join(', ')}. Chọn “Cứu trợ nhu yếu phẩm” nếu chỉ cần hàng, “Cả hai” nếu cần thêm cứu hộ.`;
}

/** Fast-track keeps the reported need, so the coordinator is told where to correct it. */
export function fastTrackSupplyHint(terms: string[] | undefined, status: string): string {
  if (!terms?.length) return '';
  return `Mô tả có nhắc cần ${terms.join(', ')} nhưng SOS chỉ chọn cứu hộ. Xử lý nhanh sẽ giữ nguyên loại này. Nếu cần hàng, ${
    status === 'SUBMITTED' ? 'bấm “Bắt đầu xác minh”, sau đó' : ''} mở “Thao tác khác” (⋯) và chọn “Chỉ xác minh SOS” để đổi loại hỗ trợ.`.replace('  ', ' ');
}
