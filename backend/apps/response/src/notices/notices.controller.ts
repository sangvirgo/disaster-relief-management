import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { NoticePageQueryDto } from './notices.dto';
import { TrackingStream } from '../tracking/tracking-stream';
import { ReporterSessionService } from '../requests/reporter-session';
import { NoticesService } from './notices.service';
import { noStore } from '@c48/technical/http/response-headers';

@Controller()
export class NoticesController {
  constructor(
    private readonly notices: NoticesService,
    private readonly sessions: ReporterSessionService,
    private readonly stream: TrackingStream,
  ) {}

  @Get('notices/updates')
  async updates(@Req() request: Request, @Res() response: Response) {
    const session = await this.sessions.require(request);
    await this.stream.subscribe('inbox:' + session.userId, response);
  }

  @Get('notices')
  async list(@Query() query: NoticePageQueryDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.notices.list(query, request);
  }

  @Post('notices/read-all')
  @HttpCode(HttpStatus.OK)
  async markAllRead(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    noStore(response);
    return this.notices.markAllRead(request);
  }

  @Post('notices/:id/read')
  @HttpCode(HttpStatus.OK)
  async markRead(
    @Param('id', new ParseUUIDPipe({ version: 'all' })) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    noStore(response);
    return this.notices.markRead(id, request);
  }
}
