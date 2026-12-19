const labels: Record<string, string> = {
  description: 'Mô tả tình hình',
  household_reference_note: 'Ghi chú về hộ gia đình',
  people_affected: 'Số người cần hỗ trợ',
  children_count: 'Số trẻ em',
  elderly_count: 'Số người cao tuổi',
  location: 'Vị trí cần hỗ trợ',
  reporter_declared_danger: 'Có nguy hiểm tính mạng',
  needs_rescue: 'Cần đội cứu hộ',
  needs_relief_supplies: 'Cần hàng cứu trợ',
  relief_items_text: 'Vật phẩm cần bổ sung',
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function displayValue(value: unknown): string {
  if (value === null) return 'Chưa rõ';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  const { coordinates } = record(value);
  if (Array.isArray(coordinates) && coordinates.length === 2) return `${coordinates[1]}, ${coordinates[0]}`;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : 'Xem chi tiết trong hồ sơ';
}

export function supplementChanges(payload?: Record<string, unknown> | null) {
  const facts = record(payload?.reported_facts);
  const previousFacts = record(payload?.previously_reported);
  return Object.entries(facts).filter(([field]) => Object.hasOwn(labels, field)).map(([field, value]) => ({
    field,
    label: labels[field]!,
    ...(Object.hasOwn(previousFacts, field) ? { previous: displayValue(previousFacts[field]) } : {}),
    current: displayValue(value),
  }));
}
