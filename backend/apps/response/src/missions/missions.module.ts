import { MissionRouteReplanner } from './mission-route-replanner';
import { MissionCloseoutService } from './mission-closeout.service';
import { Module } from '@nestjs/common';
import { MissionRoutingController } from './mission-routing.controller';
import { MissionRoutingService } from './mission-routing.service';
import { RoadRouter } from './road-router';
import { RequestIntakeModule } from '../requests/request-intake.module';
import { RequestOperationsModule } from '../operations/request-operations.module';
import { RequestResolutionModule } from '../resolution/request-resolution.module';
import { loadMissionsConfig, MISSIONS_CONFIG } from './missions.config';
import { MissionsCommandsService } from './missions-commands.service';
import { MissionsController } from './missions.controller';
import { MissionsOverdueService } from './missions-overdue.service';
import { MissionsQueriesService } from './missions-queries.service';
import { ResponseServiceTokenGuard } from '../campaigns/service-token.guard';

@Module({
  imports: [RequestIntakeModule, RequestOperationsModule, RequestResolutionModule],
  controllers: [MissionsController, MissionRoutingController],
  providers: [MissionRouteReplanner, MissionCloseoutService,
    MissionRoutingService, RoadRouter,
    { provide: MISSIONS_CONFIG, useFactory: () => loadMissionsConfig() },
    MissionsCommandsService,
    MissionsQueriesService,
    MissionsOverdueService,
    ResponseServiceTokenGuard,
  ],
  exports: [MISSIONS_CONFIG],
})
export class MissionsModule {}
