import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { EventEmitter } from 'node:events';
import type { Response } from 'express';
import type { DataSource, QueryRunner } from 'typeorm';

/** One PostgreSQL listener per API process. Browsers receive only invalidations. */
@Injectable()
export class TrackingStream implements OnModuleDestroy {
  private readonly clients = new Map<string, Set<Response>>();
  private listener?: Promise<QueryRunner>;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  private async listen(): Promise<QueryRunner> {
    const runner = this.db.createQueryRunner();
    const notify = ({ channel, payload }: { channel: string; payload: string }) => {
      if (channel !== 'reliva_tracking') return;
      this.clients.get(payload)?.forEach(response => {
        if (!response.write('data: changed\n\n')) response.end();
      });
    };
    let client: EventEmitter | undefined;
    const disconnect = () => {
      client?.off('notification', notify);
      client?.off('error', disconnect);
      client?.off('end', disconnect);
      delete this.listener;
      this.clients.forEach(group => group.forEach(response => response.end()));
      this.clients.clear();
      void runner.release().catch(() => undefined);
    };
    try {
      client = await runner.connect() as EventEmitter;
      client.on('notification', notify);
      client.once('error', disconnect);
      client.once('end', disconnect);
      await runner.query('LISTEN reliva_tracking');
      return runner;
    } catch (error) {
      disconnect();
      throw error;
    }
  }

  async subscribe(channel: string, response: Response): Promise<void> {
    this.listener ??= this.listen();
    await this.listener;
    if (response.destroyed) return;
    const group = this.clients.get(channel) ?? new Set<Response>();
    this.clients.set(channel, group);
    group.add(response);
    response.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    // Keep idle proxies open without reading the database or refreshing the UI.
    const heartbeat = setInterval(() => {
      if (!response.write(': keepalive\n\n')) response.end();
    }, 25_000);
    response.once('close', () => {
      clearInterval(heartbeat);
      group.delete(response);
      if (!group.size && this.clients.get(channel) === group) this.clients.delete(channel);
    });
    response.write('data: ready\n\n');
  }

  async onModuleDestroy(): Promise<void> {
    this.clients.forEach(group => group.forEach(response => response.end()));
    const runner = await this.listener;
    if (runner && !runner.isReleased) {
      try { await runner.query('UNLISTEN reliva_tracking'); }
      finally { await runner.release(); }
    }
  }
}
