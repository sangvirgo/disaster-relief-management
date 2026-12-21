import { Body, Controller, Get, Post, Req, Res, Query, Param, ParseUUIDPipe, UseInterceptors, HttpCode, Module } from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdempotencyService } from '@c48/technical/idempotency/idempotency';
import { IdempotencyKeyInterceptor } from '@c48/technical/idempotency/idempotency.interceptor';
import { markIdempotentReplay, noStore } from '@c48/technical/http/response-headers';
import { LogisticsAuthModule } from '../auth/logistics-auth.module';
import { TransferRoutingService } from './transfer-routing.service';
import { TransfersService } from './transfers.service';
import { RequestTransferDto, TransferCommandDto, TransferQueryDto } from './transfers.dto';

@Controller('transfers')
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}

  @Get()
  list(@Req() req: Request, @Query() query: TransferQueryDto, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.transfers.list(req, query);
  }

  @Get('pending/count')
  pending(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.transfers.pending(req);
  }

  @Get(':id')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.transfers.detail(req, id);
  }

  @Get(':id/handover-code')
  handoverCode(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.transfers.handoverCode(req, id);
  }

  @Get(':id/sources')
  sources(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.transfers.candidates(req, id, 'source');
  }

  @Get(':id/teams')
  teams(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.transfers.candidates(req, id, 'assign');
  }

  @Post()
  @UseInterceptors(IdempotencyKeyInterceptor)
  async create(@Req() req: Request, @Body() dto: RequestTransferDto, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    const result = await this.transfers.command(req, null, 'create', dto);
    markIdempotentReplay(res, result.replay);
    return result.value;
  }

  @Post(':id/seen')
  @HttpCode(200)
  async seen(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferCommandDto, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.transfers.seen(req, id, dto.expected_version);
  }

  @Post(':id/:action')
  @HttpCode(200)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async action(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('action') action: string,
    @Body() dto: TransferCommandDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    noStore(res);
    const result = await this.transfers.command(req, id, action, dto);
    markIdempotentReplay(res, result.replay);
    return result.value;
  }
}

@Module({
  imports: [LogisticsAuthModule],
  controllers: [TransfersController],
  providers: [IdempotencyService, TransfersService, TransferRoutingService],
})
export class TransfersModule {}
