import {
  Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards, UseInterceptors,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdempotencyKeyInterceptor } from '@c48/technical/idempotency/idempotency.interceptor';
import { FailureReviewDto } from '../resolution/request-resolution.dto';
import { ResponseServiceTokenGuard } from '../campaigns/service-token.guard';
import { RequestFailureReviewService } from '../resolution/request-failure-review.service';
import {
  CreateMissionDto, MissionMineQueryDto, MissionPageQueryDto, MissionReasonDto, MissionTransitionDto, MissionVersionDto,
  RecordMissionOnBehalfDto,
} from './missions.dto';
import { MissionsCommandsService } from './missions-commands.service';
import { MissionsQueriesService } from './missions-queries.service';
import { noStore, requireIdempotencyKey as key, markIdempotentReplay as replay } from '@c48/technical/http/response-headers';

type MissionRequest = Request & { idempotencyKey?: string };

@Controller()
export class MissionsController {
  constructor(
    private readonly commands: MissionsCommandsService,
    private readonly queries: MissionsQueriesService,
    private readonly failureReviews: RequestFailureReviewService,
  ) {}

  @Post('requests/:id/missions')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async offer(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) requestId: string,
    @Body() dto: CreateMissionDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.commands.offer(requestId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }

  @Get('internal/missions/:id')
  @UseGuards(ResponseServiceTokenGuard)
  async internal(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Query('request_id', new ParseUUIDPipe({ optional: true })) targetRequestId: string | undefined,
    @Query('for_pickup') forPickup: string | undefined,
    @Query('for_supply_suggestion') forSupplySuggestion: string | undefined,
    @Req() request: Request & { serviceCaller?: string },
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const logistics = request.serviceCaller === 'logistics';
    return this.queries.internal(missionId, targetRequestId, forPickup === 'true', logistics, logistics && forSupplySuggestion === 'true');
  }

  @Get('missions/mine')
  async mine(@Query() query: MissionMineQueryDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.queries.mine(query, request);
  }

  @Get('missions/overdue-offers')
  async overdueOffers(@Query() query: MissionPageQueryDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.queries.overdueOffers(query, request);
  }

  @Get('missions/:id')
  async detail(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    return this.queries.detail(missionId, request);
  }

  @Post('missions/:id/accept')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async accept(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Body() dto: MissionVersionDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.commands.accept(missionId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }

  @Post('missions/:id/decline')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async decline(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Body() dto: MissionReasonDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.commands.decline(missionId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }

  @Post('missions/:id/transition')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async transition(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Body() dto: MissionTransitionDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.commands.transition(missionId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }

  @Post('missions/:id/record-on-behalf')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async recordOnBehalf(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Body() dto: RecordMissionOnBehalfDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.commands.recordOnBehalf(missionId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }

  @Post('missions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async cancel(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Body() dto: MissionReasonDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.commands.cancel(missionId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }

  @Post('missions/:id/fail')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async fail(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Body() dto: MissionReasonDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.commands.fail(missionId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }

  @Post('missions/:id/review-failure')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async reviewFailure(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) missionId: string,
    @Body() dto: FailureReviewDto,
    @Req() request: MissionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.failureReviews.review(missionId, dto, key(request), request);
    replay(response, result.replay);
    return result.value;
  }
}
