import type { SupplyQueuePage, SupplyStatus } from './supplyModel';
const statuses: SupplyStatus[] = ['READY', 'HANDED_OVER', 'EXPIRED', 'CANCELLED'];
type Position = { group: number; cursor: string };

/** The API accepts one status per request. Traverse its four paginated queues without fetching the whole list. */
export async function readCombinedSupplyPage(cursor: string, limit: number,
  read: (status: SupplyStatus, cursor: string, limit: number) => Promise<SupplyQueuePage>,
): Promise<SupplyQueuePage> {
  let position: Position = cursor ? JSON.parse(atob(cursor)) : { group: 0, cursor: '' };
  const items: SupplyQueuePage['items'] = [];
  while (position.group < statuses.length && items.length < limit) {
    const page = await read(statuses[position.group], position.cursor, limit - items.length);
    items.push(...page.items);
    if (page.more && page.cursor) {
      position = { group: position.group, cursor: page.cursor };
      break;
    }
    position = { group: position.group + 1, cursor: '' };
  }
  const more = position.group < statuses.length;
  return { items, more, ...(more ? { cursor: btoa(JSON.stringify(position)) } : {}) };
}
