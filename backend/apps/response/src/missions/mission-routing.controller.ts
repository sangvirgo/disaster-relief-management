import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, UseInterceptors } from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdempotencyKeyInterceptor } from '@c48/technical/idempotency/idempotency.interceptor';
import { noStore, requireIdempotencyKey, markIdempotentReplay } from '@c48/technical/http/response-headers';
import { DraftPageDto, DraftVersionDto, MissionDraftDto, RouteActionDto } from './mission-routing.dto';
import { MissionRoutingService } from './mission-routing.service';
import { MissionCloseoutService } from './mission-closeout.service';

@Controller()
export class MissionRoutingController {
  constructor(private readonly routing: MissionRoutingService, private readonly closeouts: MissionCloseoutService) {}
  @Post('missions/:id/closeout')
  @HttpCode(200)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async closeout(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: DraftVersionDto,
    @Req() req: Request & { idempotencyKey?: string }, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.closeouts.closeout(id, dto.expected_version, requireIdempotencyKey(req), req);
  }
  @Get('requests/:id/nearby-suggestions')
  async nearby(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: DraftPageDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    noStore(res);
    return this.routing.nearby(id, query, req);
  }
  @Post('mission-drafts')
  @HttpCode(202)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async create(@Body() dto: MissionDraftDto, @Req() req: Request & { idempotencyKey?: string }, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    const result = await this.routing.create(dto, requireIdempotencyKey(req), req);
    markIdempotentReplay(res, result.replay);
    return result.value;
  }
  @Get('mission-drafts')
  async list(@Query() query: DraftPageDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.routing.list(query, req);
  }
  @Get('mission-drafts/:id')
  async detail(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.routing.detail(id, req);
  }
  @Post('mission-drafts/:id/offer')
  @HttpCode(201)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async offer(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DraftVersionDto,
    @Req() req: Request & { idempotencyKey?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    noStore(res);
    const result = await this.routing.offer(id, dto.expected_version, requireIdempotencyKey(req), req);
    markIdempotentReplay(res, result.replay);
    return result.value;
  }
  @Post('mission-drafts/:id/retry-route')
  @HttpCode(202)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async retry(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DraftVersionDto,
    @Req() req: Request & { idempotencyKey?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    noStore(res);
    const result = await this.routing.retry(id, dto.expected_version, requireIdempotencyKey(req), req);
    markIdempotentReplay(res, result.replay);
    return result.value;
  }
  @Get('missions/:id/route')
  async route(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.routing.route(id, req);
  }
  @Post('missions/:id/route-actions')
  @HttpCode(200)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async action(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RouteActionDto,
    @Req() req: Request & { idempotencyKey?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    noStore(res);
    const result = await this.routing.action(id, dto, requireIdempotencyKey(req), req);
    markIdempotentReplay(res, result.replay);
    return result.value;
  }
}
