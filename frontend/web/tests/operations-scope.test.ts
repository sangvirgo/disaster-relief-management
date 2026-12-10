import assert from 'node:assert/strict';
import test from 'node:test';
import { canManageCampaignOperations, canOpenOperationsPage, hasSystemOperationsGrant, operationsAssetViews } from '../src/auth/operationsScope.ts';

const campaignId = '00000000-0000-4000-8000-0000000000c1';
const scoped = { role_code: 'OPERATIONS_MANAGER', scope_type: 'CAMPAIGN', campaign_id: campaignId };
const system = { role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM', campaign_id: null };
const reviewer = { role_code: 'REVIEWER', scope_type: 'SYSTEM', campaign_id: null };

test('a campaign operations manager keeps the scoped workflow and cannot open system-wide operations pages', () => {
  const grants = [scoped, { role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null }];
  assert.equal(hasSystemOperationsGrant(grants), false);
  assert.deepEqual(['overview', 'handover', 'assets', 'reports', 'supply', 'intake'].filter(page => canOpenOperationsPage(grants, page)), [
    'overview', 'handover', 'assets',
  ]);
  assert.deepEqual(operationsAssetViews(grants), ['drives', 'campaigns']);
  assert.equal(canManageCampaignOperations(grants, campaignId), true);
  assert.equal(canManageCampaignOperations(grants, 'another-campaign'), false);
  assert.equal(canManageCampaignOperations(grants, null), false);
});

test('a SYSTEM operations grant enables system pages and a separate reviewer grant enables intake', () => {
  const grants = [scoped, system];
  assert.equal(hasSystemOperationsGrant(grants), true);
  assert.deepEqual(operationsAssetViews(grants), ['warehouses', 'drives', 'campaigns']);
  assert.equal(canOpenOperationsPage(grants, 'supply'), true);
  assert.equal(canOpenOperationsPage(grants, 'reports'), true);
  assert.equal(canManageCampaignOperations(grants, 'another-campaign'), true);
  assert.equal(canOpenOperationsPage(grants, 'intake'), false);
  assert.equal(canOpenOperationsPage([scoped, reviewer], 'intake'), true);
  assert.equal(canOpenOperationsPage([reviewer], 'overview'), true);
  assert.equal(canOpenOperationsPage([reviewer], 'handover'), false);
});
