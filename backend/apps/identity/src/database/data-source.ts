import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { postgresOptions } from '@c48/technical';
import { InitialIdentity1710000000000 } from './migrations/InitialIdentity1710000000000';
import { AddPendingEmailRegistration1792953600001 } from './migrations/AddPendingEmailRegistration1792953600001';
import { AddAuthEmailOtpGoogle1792953600000 } from './migrations/AddAuthEmailOtpGoogle1792953600000';
import { GrantExternalIdentitySelect1794144543000 } from './migrations/GrantExternalIdentitySelect1794144543000';
import { RemoveRegionScope1794700800000 } from './migrations/RemoveRegionScope1794700800000';
import { RemoveOrganizationIdentity1794787200000 } from './migrations/RemoveOrganizationIdentity1794787200000';
import { AddCampaignCoordinatorRole1794960000000 } from './migrations/AddCampaignCoordinatorRole1794960000000';
import { RetireLegacyStaffRoles1795046400000 } from './migrations/RetireLegacyStaffRoles1795046400000';
import { RetireCampaignCoordinatorRole1795132800000 } from './migrations/RetireCampaignCoordinatorRole1795132800000';
import { AddPasswordResetOtp1795651200000 } from './migrations/AddPasswordResetOtp1795651200000';
import { AllowSubCoordinatorGrant1795694400000 } from './migrations/AllowSubCoordinatorGrant1795694400000';
import { WarehouseStaff1797901000000 } from './migrations/WarehouseStaff1797901000000';

export default new DataSource(postgresOptions([InitialIdentity1710000000000, AddAuthEmailOtpGoogle1792953600000, AddPendingEmailRegistration1792953600001, GrantExternalIdentitySelect1794144543000, RemoveRegionScope1794700800000, RemoveOrganizationIdentity1794787200000, AddCampaignCoordinatorRole1794960000000, RetireLegacyStaffRoles1795046400000, RetireCampaignCoordinatorRole1795132800000, AddPasswordResetOtp1795651200000, AllowSubCoordinatorGrant1795694400000, WarehouseStaff1797901000000], 'identity'));
