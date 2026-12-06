import { AddAiAdvisoryComparison1796951000001 } from './database/migrations/AddAiAdvisoryComparison1796951000001';
import { AiConsoleSettingsModule } from './ai/ai-console-settings.module';
import { AiConsoleController } from './ai/ai-console.controller';
import { AddAiConsoleSettings1796951000000 } from './database/migrations/AddAiConsoleSettings1796951000000';
import { AddMissionRouteRecovery1796774400000 } from './database/migrations/AddMissionRouteRecovery1796774400000';
import { AddMissionRouting1796080000000 } from './database/migrations/AddMissionRouting1796080000000';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthModule, postgresOptions } from '@c48/technical';
import { InitialResponse1710000000000 } from './database/migrations/InitialResponse1710000000000';
import { AddRequestSourceIpIndex1710000000001 } from './database/migrations/AddRequestSourceIpIndex1710000000001';
import { AddEvidenceUploadIpQuota1710000000002 } from './database/migrations/AddEvidenceUploadIpQuota1710000000002';
import { AddSosFactsAndMissionKind1792953600000 } from './database/migrations/AddSosFactsAndMissionKind1792953600000';
import { AddAiAdvisory1792953600001 } from './database/migrations/AddAiAdvisory1792953600001';
import { AllowAiAdvisoryRetries1793116235000 } from './database/migrations/AllowAiAdvisoryRetries1793116235000';
import { AllowAiAdvisoryRetryAttempts1793117000000 } from './database/migrations/AllowAiAdvisoryRetryAttempts1793117000000';
import { AddAiAdvisoryClaimToken1793122000000 } from './database/migrations/AddAiAdvisoryClaimToken1793122000000';
import { RemoveOrganizationResponse1794787200000 } from './database/migrations/RemoveOrganizationResponse1794787200000';
import { AddCampaignEngagementAndSpatialMatching1794960000000 } from './database/migrations/AddCampaignEngagementAndSpatialMatching1794960000000';
import { RequestIntakeModule } from './requests/request-intake.module';
import { TrackingModule } from './tracking/tracking.module';
import { EvidenceModule } from './evidence/evidence.module';
import { RequestOperationsModule } from './operations/request-operations.module';
import { TeamsModule } from './teams/teams.module';
import { MissionsModule } from './missions/missions.module';
import { SupplyCandidatesModule } from './supply-candidates/supply-candidates.module';
import { CampaignsModule } from './campaigns/campaigns.module';
import { MapModule } from './map/map.module';
import { ReportsModule } from './reports/reports.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { WeatherModule } from './weather/weather.module';
import { NoticesModule } from './notices/notices.module';
import { RequestResolutionModule } from './resolution/request-resolution.module';
import { AiAdvisoryService } from './ai/ai-advisory.service';

@Module({
  imports: [
    TypeOrmModule.forRoot(postgresOptions([AddAiAdvisoryComparison1796951000001, AddAiConsoleSettings1796951000000, AddMissionRouteRecovery1796774400000,AddMissionRouting1796080000000,InitialResponse1710000000000, AddRequestSourceIpIndex1710000000001, AddEvidenceUploadIpQuota1710000000002, AddSosFactsAndMissionKind1792953600000, AddAiAdvisory1792953600001, AllowAiAdvisoryRetries1793116235000, AllowAiAdvisoryRetryAttempts1793117000000, AddAiAdvisoryClaimToken1793122000000, RemoveOrganizationResponse1794787200000, AddCampaignEngagementAndSpatialMatching1794960000000], 'response')),
    HealthModule,
    AiConsoleSettingsModule,
    RequestIntakeModule,
    TrackingModule,
    EvidenceModule,
    RequestOperationsModule,
    TeamsModule,
    MissionsModule,
    SupplyCandidatesModule,
    CampaignsModule,
    MapModule,
    ReportsModule,
    DashboardModule,
    WeatherModule,
    NoticesModule,
    RequestResolutionModule,
  ],
  controllers: [AiConsoleController],
  providers: [AiAdvisoryService],
})
export class AppModule {}
