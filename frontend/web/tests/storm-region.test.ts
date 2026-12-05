import assert from 'node:assert/strict';
import test from 'node:test';
import { isVietnamStormEvent } from '../src/maps/stormRegion.ts';

const storm = (longitude: number, latitude: number, country: string, iso3 = '') => ({
  geometry: { type: 'Point', coordinates: [longitude, latitude] },
  properties: { country, iso3 },
});

test('Vietnam storm filter ignores remote and unattributed cyclones', () => {
  assert.equal(isVietnamStormEvent(storm(169, -11, 'Solomon Islands', 'SLB')), false);
  assert.equal(isVietnamStormEvent(storm(87.15, -5.18, '')), false);
  assert.equal(isVietnamStormEvent(storm(108.2, 15.8, 'Viet Nam', 'VNM')), true);
  assert.equal(isVietnamStormEvent(storm(108.2, 15.8, '')), false);
  assert.equal(isVietnamStormEvent(storm(125, 15.8, 'Vietnam', 'VNM')), false);
});
