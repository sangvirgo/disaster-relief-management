export function normalizeDonationQuantity(value: string): string {
  const trimmed = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  const [rawWhole, rawFraction = ''] = trimmed.split('.');
  const whole = rawWhole!.replace(/^0+(?=\d)/, '');
  const fraction = rawFraction.replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

export function formatDonationQuantity(value?: number | string | null): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '0';
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return raw;
  const integer = match[1]!.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = match[2]?.replace(/0+$/, '');
  return fraction ? `${integer},${fraction}` : integer;
}
