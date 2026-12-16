import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignMapPoints } from '../src/features/coordinator/campaignMapPoints.ts';

const point = { campaign_id: 'a', tracking_code: 'example', status: 'SUBMITTED',
  priority: null, approx_location: { latitude: 16, longitude: 108 } };

test('overview reads all lanes and cursors, retaining each open point once', async () => {
  const seen = new Set<string>();
  const points = await campaignMapPoints(null, async params => {
    const id = params.get('campaign_match_state') + '/' + params.get('review_lane');
    seen.add(id);
    if (params.has('cursor')) return { items: [{ ...point, id: 'next' }, { ...point, id }], more: false };
    return { items: [{ ...point, id }, { ...point, id: 'closed', status: 'CLOSED' },
      { ...point, id: 'missing', approx_location: null }], more: true, cursor: 'next' };
  }, () => true);
  for (const state of ['MANUAL', 'AUTO_ATTACHED']) {
    for (const lane of ['NORMAL', 'RATE_LIMITED_REVIEW', 'PROXY_QUOTA_REVIEW']) {
      assert.ok(seen.has(state + '/' + lane));
    }
  }
  assert.equal(points.length, 7);
  assert.deepEqual(new Set(points.map(p => p.id)), new Set([...seen, 'next']));
});

test('campaign detail uses its own scope and stops paging on navigation', async () => {
  let calls = 0;
  await campaignMapPoints('a', async params => {
    assert.equal(params.get('campaign_id'), 'a');
    assert.equal(params.has('campaign_match_state'), false);
    calls++;
    return { items: [], more: true, cursor: 'next' };
  }, () => !calls);
  assert.equal(calls, 1);
});
