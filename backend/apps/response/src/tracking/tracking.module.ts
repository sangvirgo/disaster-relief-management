import { Module } from '@nestjs/common';
import { RequestIntakeModule } from '../requests/request-intake.module';
import { RequestOperationsModule } from '../operations/request-operations.module';
import { RequestResolutionModule } from '../resolution/request-resolution.module';
import { ReporterAccessService } from './reporter-access.service';
import { TrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';
import { TrackingStream } from './tracking-stream';

@Module({
  imports: [RequestIntakeModule, RequestOperationsModule, RequestResolutionModule],
  controllers: [TrackingController],
  providers: [
    ReporterAccessService,
    TrackingService,
    TrackingStream,
  ],
  exports: [ReporterAccessService, TrackingService, TrackingStream],
})
export class TrackingModule {}
