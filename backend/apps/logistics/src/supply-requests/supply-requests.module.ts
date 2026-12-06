import { Module } from '@nestjs/common';
import { MissionSupplyRoutingController } from './mission-supply-routing.controller';
import { LogisticsServiceTokenGuard } from '../auth/logistics-service-token.guard';
import { IdempotencyService } from '@c48/technical/idempotency/idempotency';
import { IdempotencyKeyInterceptor } from '@c48/technical/idempotency/idempotency.interceptor';
import { LogisticsAuthModule } from '../auth/logistics-auth.module';
import { ResponseCampaignModule } from '../integrations/response/response-campaign.module';
import { NeedsModule } from '../needs/needs.module';
import { SupplyRequestsController } from './supply-requests.controller';
import {
  loadSupplyRequestJobConfig, SUPPLY_REQUEST_JOB_CONFIG, SupplyRequestExpiryService, SupplyRequestScheduler,
} from './supply-requests-expiry.service';
import { SupplyRequestsQueriesService } from './supply-requests-queries.service';
import { SupplyRequestsService } from './supply-requests.service';
import { SupplyReturnsService } from './supply-returns.service';
import { SupplyReturnsQueriesService } from './supply-returns-queries.service';

@Module({
  imports: [LogisticsAuthModule, ResponseCampaignModule, NeedsModule],
  controllers: [SupplyRequestsController, MissionSupplyRoutingController],
  providers: [
    LogisticsServiceTokenGuard,
    IdempotencyService,
    IdempotencyKeyInterceptor,
    SupplyRequestsService,
    SupplyRequestsQueriesService,
    SupplyReturnsService,
    SupplyReturnsQueriesService,
    SupplyRequestExpiryService,
    { provide: SUPPLY_REQUEST_JOB_CONFIG, useFactory: () => loadSupplyRequestJobConfig() },
    SupplyRequestScheduler,
  ],
})
export class SupplyRequestsModule {}
