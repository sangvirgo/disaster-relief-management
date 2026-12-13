import type { RequestTimelineEvent } from '../../types/api';

function eventKey(event: RequestTimelineEvent): string {
  return JSON.stringify([event.occurred_at, event.event_type, event.public_text_code]);
}

export function mergeTimeline(current: RequestTimelineEvent[], incoming: RequestTimelineEvent[]) {
  const events = [...current];
  const currentCounts = new Map<string, number>();
  const incomingCounts = new Map<string, number>();
  for (const event of current) {
    const key = eventKey(event);
    currentCounts.set(key, (currentCounts.get(key) ?? 0) + 1);
  }
  let overlaps = false;
  for (const event of incoming) {
    const key = eventKey(event);
    const count = (incomingCounts.get(key) ?? 0) + 1;
    incomingCounts.set(key, count);
    if (count <= (currentCounts.get(key) ?? 0)) overlaps = true;
    else events.push(event);
  }
  return {
    items: events.sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at)),
    overlaps,
  };
}
