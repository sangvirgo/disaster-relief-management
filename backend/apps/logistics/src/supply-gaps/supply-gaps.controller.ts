import {
  Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UseInterceptors,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdempotencyKeyInterceptor } from '@c48/technical/idempotency/idempotency.interceptor';
import { noStore, markIdempotentReplay as replay } from '@c48/technical/http/response-headers';
import { AcceptSupplyGapDto, AddPrepareWarningDto, ApproveSupplyGapDto, UpdateReplenishmentParametersDto, DismissSupplyGapDto, SupplyGapQueryDto } from './supply-gaps.dto';
import { SupplyGapCommandRequest, SupplyGapsService } from './supply-gaps.service';
import { SupplyGapQueriesService } from './supply-gap-queries.service';
import { SupplyGapAdviceService } from './supply-gap-advice.service';

@Controller('supply-gaps')
export class SupplyGapsController {
  constructor(
    private readonly gaps: SupplyGapsService,
    private readonly queries: SupplyGapQueriesService,
    private readonly advisor: SupplyGapAdviceService,
  ) {}

  @Get()
  list(@Query() query: SupplyGapQueryDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.queries.list(query, request);
  }

  @Get('parameters')
  parameters(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.gaps.parameters(request);
  }

  @Put('parameters')
  @UseInterceptors(IdempotencyKeyInterceptor)
  async updateParameters(@Body() dto: UpdateReplenishmentParametersDto, @Req() request: SupplyGapCommandRequest,
    @Res({ passthrough: true }) response: Response) {
    noStore(response);
    const result = await this.gaps.updateParameters(dto, request);
    replay(response, result.replay);
    return result.value;
  }

  @Get(':id')
  detail(@Param('id', new ParseUUIDPipe({ version: 'all' })) id: string, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.queries.detail(id, request);
  }

  /** Re-evaluates suggestions only; no drive, transfer or stock movement is created. Safe to repeat. */
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.gaps.refresh(request);
  }

  /** Advice only (Gemini, then the local model, then stock rules); it creates and changes nothing. */
  @Post('ai-advice')
  @HttpCode(HttpStatus.OK)
  advice(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.advisor.advise(request);
  }

  @Post('prepare')
  @HttpCode(HttpStatus.OK)
  prepare(@Body() dto: AddPrepareWarningDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.gaps.addPrepareWarning(dto, request);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async approve(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) id: string,
    @Body() dto: ApproveSupplyGapDto,
    @Req() request: SupplyGapCommandRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.gaps.approve(id, dto, request);
    replay(response, result.replay);
    return result.value;
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async accept(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) id: string,
    @Body() dto: AcceptSupplyGapDto,
    @Req() request: SupplyGapCommandRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.gaps.accept(id, dto, request);
    replay(response, result.replay);
    return result.value;
  }

  @Post(':id/dismiss')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async dismiss(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) id: string,
    @Body() dto: DismissSupplyGapDto,
    @Req() request: SupplyGapCommandRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    const result = await this.gaps.dismiss(id, dto, request);
    replay(response, result.replay);
    return result.value;
  }
}
