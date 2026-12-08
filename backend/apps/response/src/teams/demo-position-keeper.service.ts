import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

/**
 * Demo deployments only (C48_DEMO_KEEP_TEAM_POSITIONS=on): keeps each team's last saved position inside the 30-minute
 * dispatch window, so nobody has to report positions again during a demonstration. Locations are never changed.
 */
@Injectable()
export class DemoPositionKeeperService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DemoPositionKeeperService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  onModuleInit(): void {
    if (process.env.C48_DEMO_KEEP_TEAM_POSITIONS !== 'on') return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 5 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async refresh(): Promise<void> {
    try {
      await this.dataSource.query("UPDATE team_position SET captured_at=now() WHERE captured_at < now()-interval '10 minutes'");
    } catch {
      this.logger.warn('DEMO_POSITION_REFRESH_FAILED');
    }
  }
}
