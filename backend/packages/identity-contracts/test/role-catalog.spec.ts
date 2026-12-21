import { hasPermission, ROLE_PERMISSIONS, type Grant } from '../src/permissions';

describe('role catalog after retiring staff roles', () => {
  it('no longer defines the retired staff roles', () => {
    expect(Object.keys(ROLE_PERMISSIONS)).not.toEqual(expect.arrayContaining(['CAMPAIGN_MANAGER', 'INTAKE_STAFF', 'DISTRIBUTION_STAFF']));
  });

  it('allows drive management by operations managers and local staff', () => {
    expect(ROLE_PERMISSIONS.COORDINATOR).toContain('CAMPAIGN_MANAGE');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('DONATION_DRIVE_MANAGE');
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      if (role === 'OPERATIONS_MANAGER' || role === 'WAREHOUSE_STAFF') continue;
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('DONATION_DRIVE_MANAGE');
    }
  });

  it('keeps campaign setup (create, activate, area change) with the coordinator only', () => {
    expect(ROLE_PERMISSIONS.COORDINATOR).toContain('CAMPAIGN_SETUP_MANAGE');
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      if (role === 'COORDINATOR') continue;
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('CAMPAIGN_SETUP_MANAGE');
    }
    const coordinator: Grant = { role_code: 'COORDINATOR', scope_type: 'SYSTEM' };
    const manager: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' };
    expect(hasPermission([coordinator], 'CAMPAIGN_SETUP_MANAGE', { campaignId: null })).toBe(true);
    expect(hasPermission([manager], 'CAMPAIGN_SETUP_MANAGE', { campaignId: null })).toBe(false);
  });

  it('lets coordinators read campaign warehouse assignments but reserves changes for the operations manager', () => {
    expect(ROLE_PERMISSIONS.COORDINATOR).toContain('CAMPAIGN_WAREHOUSE_VIEW');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('CAMPAIGN_WAREHOUSE_VIEW');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('CAMPAIGN_WAREHOUSE_MANAGE');
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      if (role === 'OPERATIONS_MANAGER') continue;
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('CAMPAIGN_WAREHOUSE_MANAGE');
    }
    const coordinator: Grant = { role_code: 'COORDINATOR', scope_type: 'SYSTEM' };
    expect(hasPermission([coordinator], 'CAMPAIGN_WAREHOUSE_MANAGE', { campaignId: 'campaign-a' })).toBe(false);
    expect(hasPermission([coordinator], 'CAMPAIGN_WAREHOUSE_VIEW', { campaignId: 'campaign-a' })).toBe(true);
  });

  it('keeps the operations manager as the union of the retired intake duties and the warehouse hand-over', () => {
    for (const permission of ['DONATION_INTAKE', 'SUPPLY_REQUEST_HANDOVER', 'STOCK_ADJUST_REQUEST'] as const) {
      expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain(permission);
    }
  });

  it('limits warehouse staff to the assigned warehouse even with a citizen grant', () => {
    const grants: Grant[] = [{ role_code: 'WAREHOUSE_STAFF', scope_type: 'WAREHOUSE', warehouse_id: 'w1' },
      { role_code: 'CITIZEN', scope_type: 'SYSTEM' }];
    for (const action of ['DONATION_DRIVE_MANAGE', 'SUPPLY_REQUEST_HANDOVER', 'SUPPLY_GAP_VIEW', 'STOCK_ADJUST_REQUEST'] as const) {
      expect(hasPermission(grants, action, { warehouseId: 'w1' })).toBe(true);
      expect(hasPermission(grants, action, { warehouseId: 'w2' })).toBe(false);
      expect(hasPermission(grants, action, {})).toBe(false);
    }
    for (const action of ['ADJUSTMENT_REVIEW', 'DONATION_INTAKE', 'SUPPLY_GAP_MANAGE', 'DONATION_REVIEW', 'ASSET_MANAGE', 'MAP_READ'] as const) {
      expect(hasPermission(grants, action, { warehouseId: 'w1' })).toBe(false);
    }
  });

  it('keeps reviewers to donation review only', () => {
    expect(ROLE_PERMISSIONS.REVIEWER).toEqual(['DONATION_REVIEW']);
  });

  it('confines a campaign-scoped operations manager to its own campaign', () => {
    const grant: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'CAMPAIGN', campaign_id: 'campaign-a' };
    expect(hasPermission([grant], 'SUPPLY_REQUEST_HANDOVER', { campaignId: 'campaign-a' })).toBe(true);
    expect(hasPermission([grant], 'SUPPLY_REQUEST_HANDOVER', { campaignId: 'campaign-b' })).toBe(false);
    expect(hasPermission([grant], 'SUPPLY_REQUEST_HANDOVER', { campaignId: null })).toBe(false);
  });

  it('lets only a system-scoped operations manager reach catalog-wide permissions through SYSTEM scope', () => {
    const system: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' };
    const campaign: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'CAMPAIGN', campaign_id: 'campaign-a' };
    expect(hasPermission([system], 'CATALOG_MANAGE', {})).toBe(true);
    expect(hasPermission([system], 'SUPPLY_REQUEST_HANDOVER', { campaignId: 'campaign-b' })).toBe(true);
    expect(hasPermission([campaign], 'DONATION_INTAKE', { campaignId: 'campaign-b' })).toBe(false);
  });

  it('lets coordinators, not operations staff, estimate and confirm SOS goods needs', () => {
    expect(ROLE_PERMISSIONS.COORDINATOR).toContain('NEED_ESTIMATE_CONFIRM');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).not.toContain('NEED_ESTIMATE_CONFIRM');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).not.toContain('NEED_MANAGE');
    const coordinator: Grant = { role_code: 'COORDINATOR', scope_type: 'SYSTEM' };
    const manager: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' };
    expect(hasPermission([coordinator], 'NEED_ESTIMATE_CONFIRM', { campaignId: 'campaign-a' })).toBe(true);
    expect(hasPermission([manager], 'NEED_ESTIMATE_CONFIRM', { campaignId: 'campaign-a' })).toBe(false);
    expect(hasPermission([coordinator], 'NEED_MANAGE', { campaignId: 'campaign-a' })).toBe(true);
  });

  it('keeps need norm management with the system-scoped operations manager only', () => {
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('NEED_NORM_MANAGE');
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      if (role === 'OPERATIONS_MANAGER') continue;
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('NEED_NORM_MANAGE');
    }
    const campaign: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'CAMPAIGN', campaign_id: 'campaign-a' };
    const system: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' };
    expect(hasPermission([system], 'NEED_NORM_MANAGE', { systemAction: 'NEED_NORM_MANAGE' })).toBe(true);
    expect(hasPermission([campaign], 'NEED_NORM_MANAGE', { systemAction: 'NEED_NORM_MANAGE' })).toBe(false);
  });

  it('limits global supply-gap actions to the operations manager', () => {
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      if (role === 'OPERATIONS_MANAGER') continue;
      if (role !== 'WAREHOUSE_STAFF') expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('SUPPLY_GAP_VIEW');
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('SUPPLY_GAP_MANAGE');
    }
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('SUPPLY_GAP_VIEW');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('SUPPLY_GAP_MANAGE');
    const coordinator: Grant = { role_code: 'COORDINATOR', scope_type: 'SYSTEM' };
    expect(hasPermission([coordinator], 'SUPPLY_GAP_VIEW', { campaignId: null })).toBe(false);
    expect(hasPermission([coordinator], 'SUPPLY_GAP_MANAGE', { campaignId: null })).toBe(false);
    const campaignManager: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'CAMPAIGN', campaign_id: 'campaign-a' };
    expect(hasPermission([campaignManager], 'SUPPLY_GAP_MANAGE', { campaignId: null })).toBe(false);
    const system: Grant = { role_code: 'OPERATIONS_MANAGER', scope_type: 'SYSTEM' };
    expect(hasPermission([system], 'SUPPLY_GAP_MANAGE', { campaignId: null })).toBe(true);
  });

  it('lets team leaders and coordinators request goods, and warehouse staff hand them over locally', () => {
    expect(ROLE_PERMISSIONS.VOLUNTEER).toContain('SUPPLY_REQUEST_CREATE');
    expect(ROLE_PERMISSIONS.COORDINATOR).toContain('SUPPLY_REQUEST_CREATE');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).not.toContain('SUPPLY_REQUEST_CREATE');
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      if (role === 'OPERATIONS_MANAGER' || role === 'WAREHOUSE_STAFF') continue;
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('SUPPLY_REQUEST_HANDOVER');
    }
  });

  it('keeps team setup and skills with ADMIN; coordinators read team readiness only', () => {
    expect(ROLE_PERMISSIONS.ADMIN).toContain('TEAM_MANAGE_ANY');
    expect(ROLE_PERMISSIONS.COORDINATOR).not.toContain('TEAM_MANAGE_ANY');
    expect(ROLE_PERMISSIONS.COORDINATOR).toContain('TEAM_READ');
  });

  it('keeps stock adjustment request and review with the operations manager; reviewers do not adjust stock', () => {
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('STOCK_ADJUST_REQUEST');
    expect(ROLE_PERMISSIONS.OPERATIONS_MANAGER).toContain('ADJUSTMENT_REVIEW');
    expect(ROLE_PERMISSIONS.REVIEWER).not.toContain('ADJUSTMENT_REVIEW');
    expect(ROLE_PERMISSIONS.REVIEWER).not.toContain('STOCK_ADJUST_REQUEST');
  });
});
