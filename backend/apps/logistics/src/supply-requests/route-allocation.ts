/** Largest remainder in integer units. Keep the full demand on the receipt for reconciliation. */
export function allocateRouteStock<T extends { item_id: string; request_id: string; units: bigint }>(
  lines: T[], free: ReadonlyMap<string, bigint>, order: string[],
) {
  const result = new Map<T, bigint>();
  for (const item of new Set(lines.map(line => line.item_id))) {
    const group = lines.filter(line => line.item_id === item);
    const total = group.reduce((sum, line) => sum + line.units, 0n);
    const stock = free.get(item) ?? 0n;
    const budget = stock < total ? stock : total;
    let extra = budget;
    const shares = group.map(line => {
      const units = budget * line.units / total;
      extra -= units;
      result.set(line, units);
      return { line, remainder: budget * line.units % total };
    });
    shares.sort((a, b) => a.remainder === b.remainder
      ? order.indexOf(a.line.request_id) - order.indexOf(b.line.request_id)
      : a.remainder > b.remainder ? -1 : 1);
    for (const { line } of shares) {
      if (extra <= 0n) break;
      result.set(line, result.get(line)! + 1n);
      extra--;
    }
  }
  return result;
}
