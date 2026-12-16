type Point = { latitude: number; longitude: number };
type MapRequest = { id: string; tracking_code: string; status: string; priority: string | null;
  campaign_id?: string | null; approx_location?: Point | null };
type Page = { items: MapRequest[]; more: boolean; cursor?: string };
export type MapPoint = {
  id: string; tracking_code: string; priority: string | null; campaign_match_state: string; location: Point;
};

const closed = new Set(['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE']);

// Requests default to the normal lane. A review flag must never hide an open SOS on the map.
export async function campaignMapPoints(
  campaignId: string | null, read: (params: URLSearchParams) => Promise<Page>, isCurrent: () => boolean,
): Promise<MapPoint[]> {
  const filters = campaignId
    ? [new URLSearchParams({ campaign_id: campaignId })]
    : ['AUTO_ATTACHED', 'MANUAL'].map(state => new URLSearchParams({ campaign_match_state: state }));
  const points = new Map<string, MapPoint>();
  for (const filter of filters) {
    for (const lane of ['NORMAL', 'RATE_LIMITED_REVIEW', 'PROXY_QUOTA_REVIEW']) {
      const params = new URLSearchParams(filter);
      params.set('review_lane', lane);
      params.set('limit', '100');
      while (isCurrent()) {
        const page = await read(params);
        for (const item of page.items) {
          if (!item.campaign_id || !item.approx_location || closed.has(item.status)) continue;
          points.set(item.id, { id: item.id, tracking_code: item.tracking_code,
            priority: item.priority, campaign_match_state: 'CAMPAIGN', location: item.approx_location });
        }
        if (!page.more || !page.cursor) break;
        params.set('cursor', page.cursor);
      }
    }
  }
  return [...points.values()];
}
