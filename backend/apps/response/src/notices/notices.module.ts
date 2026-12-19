import { TrackingModule } from '../tracking/tracking.module';
import { Module } from '@nestjs/common';
import { RequestIntakeModule } from '../requests/request-intake.module';
import { NoticesController } from './notices.controller';
import { NoticesService } from './notices.service';

@Module({
  imports: [RequestIntakeModule, TrackingModule],
  controllers: [NoticesController],
  providers: [NoticesService],
})
export class NoticesModule {}
