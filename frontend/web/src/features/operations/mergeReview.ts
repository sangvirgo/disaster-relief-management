type Batch<T> = {
  items?: T[];
  positions?: { at: string; cursor: string }[];
  next_cursor?: string | null;
  cursor?: string | null;
  more?: boolean;
};

type Position = { r: string | null; d: string | null };

// Advance each stream only through the last row that actually appeared on screen.
// An empty cursor still means the first page. Null means exhausted.
export function mergeReview<T extends Record<string, unknown>>(
  receipts: Batch<T>, disputes: Batch<T>, start: Position, limit: number,
) {
  const streams = { r: receipts, d: disputes };
  const next: Position = { ...start };
  const rows = (['r', 'd'] as const).flatMap(key => {
    const batch = streams[key];
    return (batch.items ?? []).map((item, i) => ({
      item, key, at: batch.positions?.[i]?.at ?? String(item.created_at ?? item.opened_at),
    }));
  });
  // ISO UTC timestamps include microseconds. Stable ties keep the server's ID order.
  rows.sort((a, b) => a.at === b.at ? 0 : a.at > b.at ? -1 : 1);
  const visible = rows.slice(0, limit);
  for (const key of ['r', 'd'] as const) {
    const batch = streams[key];
    const consumed = visible.filter(row => row.key === key).length;
    if (consumed === (batch.items?.length ?? 0)) {
      next[key] = batch.next_cursor || (batch.more ? batch.cursor || null : null);
    } else if (consumed > 0) {
      const resume = batch.positions?.[consumed - 1]?.cursor;
      if (!resume) throw new Error('Chưa thể phân trang hồ sơ. Vui lòng tải lại danh sách.');
      next[key] = resume;
    }
  }
  return {
    items: visible.map(({ item, key }) => ({ ...item, _recordKind: key === 'r' ? 'receipt' : 'dispute' })),
    nextCursor: next.r !== null || next.d !== null ? JSON.stringify(next) : null,
  };
}
