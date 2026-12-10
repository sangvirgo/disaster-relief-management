import { assetViews } from '../app/routeViews.ts';
import type { GrantShape } from './subCoordinator';

const campaignAssetViews = ['drives', 'campaigns'] as const;

export function hasSystemOperationsGrant(grants: readonly GrantShape[]): boolean {
  return grants.some(grant => grant.role_code === 'OPERATIONS_MANAGER' && grant.scope_type === 'SYSTEM' && !grant.campaign_id);
}

export function canManageCampaignOperations(grants: readonly GrantShape[], campaignId: string | null): boolean {
  return hasSystemOperationsGrant(grants) || Boolean(campaignId && grants.some(grant => grant.role_code === 'OPERATIONS_MANAGER'
    && grant.scope_type === 'CAMPAIGN' && grant.campaign_id === campaignId));
}

export function operationsAssetViews(grants: readonly GrantShape[]): readonly (typeof assetViews)[number][] {
  return hasSystemOperationsGrant(grants) ? assetViews : campaignAssetViews;
}

export function canOpenOperationsPage(grants: readonly GrantShape[], page: string): boolean {
  const managesSystem = hasSystemOperationsGrant(grants);
  const manages = managesSystem || grants.some(grant => grant.role_code === 'OPERATIONS_MANAGER'
    && grant.scope_type === 'CAMPAIGN' && Boolean(grant.campaign_id));
  const reviews = grants.some(grant => grant.role_code === 'REVIEWER');

  switch (page) {
    case 'intake': return reviews;
    case 'overview': return manages || reviews;
    case 'handover':
    case 'assets': return manages;
    case 'reports':
    case 'supply': return managesSystem;
    default: return false;
  }
}
