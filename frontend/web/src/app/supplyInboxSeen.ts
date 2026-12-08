export const SUPPLY_INBOX_SEEN = 'c48:supply-inbox-seen';
const keyFor = (userId: string) => `${SUPPLY_INBOX_SEEN}:${userId}`;
const fallback = new Map<string, Set<string>>();

/** Account-scoped read state, independent from stock and request transitions. */
export function readSupplyInboxSeen(userId: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(keyFor(userId)) || '[]');
    return new Set([...(fallback.get(userId) ?? []), ...(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [])]);
  } catch { return new Set(fallback.get(userId)); }
}

export function markSupplyInboxSeen(userId: string, ids: string[]) {
  const seen = readSupplyInboxSeen(userId);
  ids.forEach(id => seen.add(id));
  fallback.set(userId, seen);
  try { localStorage.setItem(keyFor(userId), JSON.stringify([...seen])); } catch { /* Session-only read state when storage is unavailable. */ }
  window.dispatchEvent(new Event(SUPPLY_INBOX_SEEN));
}

export function unreadSupplyInbox(ids: string[], seen: Set<string>) {
  return [...new Set(ids)].filter(id => !seen.has(id)).length;
}
