const FINAL_STATE_MESSAGES: Record<string, string> = {
  RESOLVED: 'SOS đã được giải quyết.',
  CLOSED: 'Điều phối viên đã kết thúc xử lý hồ sơ.',
  CANCELLED: 'SOS đã được hủy.',
  REJECTED: 'Yêu cầu SOS đã bị từ chối.',
  DUPLICATE: 'Yêu cầu SOS đã được xác định là trùng lặp.',
};

export function outcomeMessageForStatus(status: string): string {
  return (
    FINAL_STATE_MESSAGES[status] ??
    'Điều phối viên sẽ kiểm tra trước khi kết thúc hồ sơ hoặc hủy SOS.'
  );
}
