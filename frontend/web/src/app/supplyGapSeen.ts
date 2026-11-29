export const SUPPLY_GAPS_SEEN = 'c48:supply-gaps-seen';
const keyFor = (userId: string) => `c48:supply-gap-seen:${userId}`;

/** Local read state belongs to one account; it never changes the proposal's business status. */
export function readSeenSupplyGaps(userId: string): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(keyFor(userId)) || '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);
  } catch { return new Set(); }
}

export function markSupplyGapSeen(userId: string, id: string) {
  const seen = readSeenSupplyGaps(userId);
  seen.add(id);
  try { localStorage.setItem(keyFor(userId), JSON.stringify([...seen])); } catch { return; }
  window.dispatchEvent(new Event(SUPPLY_GAPS_SEEN));
}
