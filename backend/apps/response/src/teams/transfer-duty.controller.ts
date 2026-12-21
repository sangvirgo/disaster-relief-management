import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { IsLatitude, IsLongitude, IsOptional } from 'class-validator';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { ResponseServiceTokenGuard } from '../campaigns/service-token.guard';
import { ReporterSessionService } from '../requests/reporter-session';

type Caller = { serviceCaller?: string };
class Origin {
  @IsOptional() @IsLatitude() lat?: number;
  @IsOptional() @IsLongitude() lon?: number;
}
type Carrier = { id: string; name: string; vehicle_plate: string | null; phone: string | null; leader_id: string };
const candidates = `SELECT t.id,t.name,t.vehicle_plate,tm.user_id AS leader_id,
    COALESCE(tm.leader_phone,t.contact_phone) AS phone
    FROM rescue_team t JOIN team_member tm ON tm.team_id=t.id AND tm.member_role='LEADER' AND tm.left_at IS NULL
    WHERE t.status='ACTIVE' AND t.reporting_mode='APP' AND t.availability='AVAILABLE'
      AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.team_id=t.id AND m.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE'))`;

function logisticsOnly(req: Caller) {
  if (req.serviceCaller !== 'logistics') throw new AppError('FORBIDDEN', { status: 403 });
}

@Controller('internal/transfer-duty')
@UseGuards(ResponseServiceTokenGuard)
export class TransferDutyController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly sessions: ReporterSessionService,
  ) {}

  private async profiles(rows: Carrier[]) {
    const names = new Map<string, string>();
    for (let i = 0; i < rows.length; i += 100) {
      const ids = rows.slice(i, i + 100).map((row) => row.leader_id);
      try {
        for (const profile of await this.sessions.lookupUsers(ids)) names.set(profile.id, profile.display_name);
      } catch {
        /* A missing display name must not change team eligibility. */
      }
    }
    return rows.map(({ leader_id, ...team }) => ({ ...team, leader_name: names.get(leader_id) ?? null }));
  }

  @Post('candidates')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async available(@Req() req: Caller, @Body() origin: Origin) {
    logisticsOnly(req);
    return this.profiles(
      await this.db.query(
        candidates +
          ` AND t.transfer_duty_id IS NULL
      ORDER BY (SELECT ST_Distance(p.location, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography)
        FROM team_position p WHERE p.team_id=t.id AND p.captured_at >= now()-interval '30 minutes')
        NULLS LAST,t.name,t.id`,
        [origin.lon ?? null, origin.lat ?? null],
      ),
    );
  }

  @Get('leader/:user')
  @Header('Cache-Control', 'no-store')
  async leader(@Req() req: Caller, @Param('user', ParseUUIDPipe) user: string) {
    logisticsOnly(req);
    const teams: { id: string }[] = await this.db.query(
      `SELECT t.id FROM rescue_team t
      JOIN team_member tm ON tm.team_id=t.id AND tm.user_id=$1 AND tm.member_role='LEADER' AND tm.left_at IS NULL
      WHERE t.status='ACTIVE' AND t.reporting_mode='APP'`,
      [user],
    );
    return teams.map((t) => t.id);
  }

  @Post(':team/:transfer/assign')
  @HttpCode(200)
  async assign(@Req() req: Caller, @Param('team', ParseUUIDPipe) team: string, @Param('transfer', ParseUUIDPipe) transfer: string) {
    logisticsOnly(req);
    const row = await this.db.transaction(async (manager) => {
      // Mission offers hold a shared lock on this row. Re-read duties after acquiring the exclusive lock.
      await manager.query('SELECT id FROM rescue_team WHERE id=$1 FOR UPDATE', [team]);
      const [candidate] = await manager.query(candidates + ' AND t.id=$1 AND (t.transfer_duty_id IS NULL OR t.transfer_duty_id=$2)', [
        team,
        transfer,
      ]);
      if (!candidate) throw new AppError('TEAM_BUSY', { status: 409 });
      await manager.query('UPDATE rescue_team SET transfer_duty_id=$2 WHERE id=$1', [team, transfer]);
      return candidate;
    });
    return (await this.profiles([row]))[0];
  }

  @Post(':team/:transfer/release')
  @HttpCode(200)
  async release(@Req() req: Caller, @Param('team', ParseUUIDPipe) team: string, @Param('transfer', ParseUUIDPipe) transfer: string) {
    logisticsOnly(req);
    await this.db.query('UPDATE rescue_team SET transfer_duty_id=NULL WHERE id=$1 AND transfer_duty_id=$2', [team, transfer]);
    return { released: true };
  }
}
