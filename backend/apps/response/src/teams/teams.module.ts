import { Module } from '@nestjs/common';
import { TransferDutyController } from './transfer-duty.controller';
import { ResponseServiceTokenGuard } from '../campaigns/service-token.guard';
import { RequestIntakeModule } from '../requests/request-intake.module';
import { DemoPositionKeeperService } from './demo-position-keeper.service';
import { TeamsController } from './teams.controller';
import { TeamsProfileService } from './teams-profile.service';
import { TeamsPositionService } from './teams-position.service';
import { TeamsQueriesService } from './teams-queries.service';
import { TeamsMembershipService } from './teams-membership.service';
import { TeamsService } from './teams.service';

@Module({
  imports: [RequestIntakeModule],
  controllers: [TeamsController, TransferDutyController],
  providers: [ResponseServiceTokenGuard, TeamsService, TeamsQueriesService, TeamsProfileService, TeamsPositionService, TeamsMembershipService, DemoPositionKeeperService],
  exports: [TeamsService],
})
export class TeamsModule {}
