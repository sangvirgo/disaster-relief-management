/** Keep server page boundaries and the first occurrence of each group. */
export function groupQueuePage<T extends { tracking_code: string }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const root = /^([0-9A-HJKMNP-TV-Z]{10})-[12]$/.exec(item.tracking_code)?.[1];
    const key = root ? 'group:' + root : 'single:' + item.tracking_code;
    const rows = groups.get(key) ?? [];
    rows.push(item);
    groups.set(key, rows);
  }
  return [...groups].flatMap(([key, rows]) => {
    if (!key.startsWith('group:')) return rows;
    return rows.sort((a, b) => a.tracking_code.localeCompare(b.tracking_code)).map((row, index) => ({
      ...row, groupPosition: rows.length === 1 ? 'partial' : index === 0 ? 'first' : 'last',
    }));
  });
}
