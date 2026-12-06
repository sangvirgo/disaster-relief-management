import { AllowReferralResolution1796947200000 } from './migrations/AllowReferralResolution1796947200000';
import { AddMissionRouteRecovery1796774400000 } from './migrations/AddMissionRouteRecovery1796774400000';
import { AddMissionRouting1796080000000 } from './migrations/AddMissionRouting1796080000000';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { postgresOptions } from '@c48/technical';
import { InitialResponse1710000000000 } from './migrations/InitialResponse1710000000000';
import { AddRequestSourceIpIndex1710000000001 } from './migrations/AddRequestSourceIpIndex1710000000001';
import { AddEvidenceUploadIpQuota1710000000002 } from './migrations/AddEvidenceUploadIpQuota1710000000002';
import { AddSosFactsAndMissionKind1792953600000 } from './migrations/AddSosFactsAndMissionKind1792953600000';
import { AddAiAdvisory1792953600001 } from './migrations/AddAiAdvisory1792953600001';
import { GrantAiAdvisoryRead1792953600002 } from './migrations/GrantAiAdvisoryRead1792953600002';
import { AllowAiAdvisoryRetries1793116235000 } from './migrations/AllowAiAdvisoryRetries1793116235000';
import { AllowAiAdvisoryRetryAttempts1793117000000 } from './migrations/AllowAiAdvisoryRetryAttempts1793117000000';
import { AddAiAdvisoryClaimToken1793122000000 } from './migrations/AddAiAdvisoryClaimToken1793122000000';
import { ExtendDemoCentralCoverage1794441600000 } from './migrations/ExtendDemoCentralCoverage1794441600000';
import { AddNationwideTeamCoverage1794528000000 } from './migrations/AddNationwideTeamCoverage1794528000000';
import { RemoveRegionCoverage1794700800000 } from './migrations/RemoveRegionCoverage1794700800000';
import { RemoveOrganizationResponse1794787200000 } from './migrations/RemoveOrganizationResponse1794787200000';
import { AddRequestClaim1794873600000 } from './migrations/AddRequestClaim1794873600000';
import { AddCampaignEngagementAndSpatialMatching1794960000000 } from './migrations/AddCampaignEngagementAndSpatialMatching1794960000000';
import { MakeAiCallBudgetConfigurable1795000000000 } from './migrations/MakeAiCallBudgetConfigurable1795000000000';
import { AddReliefItemsText1795824000000 } from './migrations/AddReliefItemsText1795824000000';

import { ScopeFailureReviewsToMissionVersion1795900000000 } from './migrations/ScopeFailureReviewsToMissionVersion1795900000000';
import { RemoveTeamReadinessLatch1795990000000 } from './migrations/RemoveTeamReadinessLatch1795990000000';

export default new DataSource(postgresOptions([AllowReferralResolution1796947200000,AddMissionRouteRecovery1796774400000,AddMissionRouting1796080000000,InitialResponse1710000000000, AddRequestSourceIpIndex1710000000001, AddEvidenceUploadIpQuota1710000000002, AddSosFactsAndMissionKind1792953600000, AddAiAdvisory1792953600001, GrantAiAdvisoryRead1792953600002, AllowAiAdvisoryRetries1793116235000, AllowAiAdvisoryRetryAttempts1793117000000, AddAiAdvisoryClaimToken1793122000000, ExtendDemoCentralCoverage1794441600000, AddNationwideTeamCoverage1794528000000, RemoveRegionCoverage1794700800000, RemoveOrganizationResponse1794787200000, AddRequestClaim1794873600000, AddCampaignEngagementAndSpatialMatching1794960000000, MakeAiCallBudgetConfigurable1795000000000, AddReliefItemsText1795824000000, ScopeFailureReviewsToMissionVersion1795900000000, RemoveTeamReadinessLatch1795990000000], 'response'));
