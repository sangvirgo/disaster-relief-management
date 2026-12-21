import type { RoleGrant } from '../../types/api';

// Undefined selects the staff queue. A receipt without a campaign requires system scope.
export function intakeAccess(grants: RoleGrant[], campaignId?: string | null) {
  const scoped = grants.filter(g => g.scope_type === 'SYSTEM' ||
    (g.scope_type === 'CAMPAIGN' && !!g.campaign_id &&
      (campaignId === undefined || g.campaign_id === campaignId)));
  const canReview = scoped.some(g => g.role_code === 'REVIEWER');
  return { canReview, canCount: canReview || scoped.some(g => g.role_code === 'OPERATIONS_MANAGER') };
}
