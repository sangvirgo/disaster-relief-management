import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { RequestResolutionFinalizer } from './request-resolution-finalizer.service';
import { RequestResolutionService, type AutomaticResolutionCandidate } from './request-resolution.service';

interface RecoveryIntent {
  id: string;
  state: 'PENDING' | 'ABORTING';
  abort_reason: string;
}

const intervalMs = 30_000;
const jobName = 'response-resolution-recovery';
const automaticBatchSize = 25;

@Injectable()
export class RequestResolutionRecoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RequestResolutionRecoveryService.name);
  private timer?: NodeJS.Timeout;
  private active = false;
  private automaticCursor: string | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly finalizer: RequestResolutionFinalizer,
    private readonly resolutions: RequestResolutionService,
  ) {}

  onModuleInit(): void {
    if (process.env.SCHEDULER_ENABLED !== 'true' && process.env.RESOLUTION_RECOVERY_ENABLED !== 'true') return;
    this.active = true;
    this.scheduleNext();
  }

  onModuleDestroy(): void {
    this.active = false;
    if (this.timer) clearTimeout(this.timer);
  }

  async runOnce(): Promise<void> {
    const runner = this.dataSource.createQueryRunner();
    let locked = false;
    try {
      await runner.connect();
      const locks = await runner.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [jobName]) as Array<{ locked: boolean }>;
      locked = Boolean(locks[0]?.locked);
      if (!locked) return;

      const intents = await runner.query(
        `SELECT i.id,i.state,COALESCE(
            (SELECT e.reason FROM request_event e WHERE e.request_id=i.request_id
              AND e.event_type IN ('RESOLUTION_ABORT_REQUESTED','CANCELLATION_ABORT_REQUESTED')
              AND e.payload->>'operation_id'=i.id::text ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1),
            i.reason
          ) AS abort_reason
         FROM resolution_intent i JOIN assistance_request r ON r.id=i.request_id
        WHERE r.status='RESOLVING' AND i.state IN ('PENDING','ABORTING')
        ORDER BY i.created_at,i.id LIMIT 100`,
      ) as RecoveryIntent[];
      for (const intent of intents) {
        try {
          if (intent.state === 'PENDING') await this.finalizer.completePending(intent.id);
          else await this.finalizer.abortIntent(intent.id, intent.abort_reason);
        } catch (error) {
          const code = error instanceof AppError ? error.code : 'UNEXPECTED';
          this.logger.warn(`Resolution recovery deferred (${code}) for operation ${intent.id}`);
        }
      }
      const candidates = await runner.query(
        `SELECT r.id,r.status,r.version,r.work_cycle,r.campaign_id,r.reporter_user_id,r.logistics_admitted_at,
                completed.coordinator_user_id,
                CASE WHEN completed.is_routed THEN completed.id END AS routed_mission_id,
                anchor.campaign_id AS route_campaign_id,
                completed.is_routed AND (
                  COALESCE(source.route_plan->'supply_plan' <> 'null'::jsonb,false) OR EXISTS (
                    SELECT 1 FROM mission_route_revision initial WHERE initial.mission_id=completed.id
                      AND initial.revision=1 AND initial.plan->'supply_plan' <> 'null'::jsonb
                  )
                ) AS route_has_supply
           FROM assistance_request r
           JOIN LATERAL (
             SELECT m.id,m.coordinator_user_id,m.is_routed
               FROM mission_request_projection m
              WHERE m.request_id=r.id AND m.work_cycle=r.work_cycle AND m.status='COMPLETED'
                AND (CASE WHEN m.is_routed THEN m.parent_status IN ('COMPLETED','PARTIALLY_COMPLETED')
                     ELSE m.mission_kind <> 'DELIVERY' END)
              ORDER BY m.is_routed DESC,m.created_at DESC,m.id DESC LIMIT 1
           ) completed ON TRUE
           JOIN mission source ON source.id=completed.id
           JOIN assistance_request anchor ON anchor.id=source.request_id
          WHERE r.status='TRIAGED' AND ($1::uuid IS NULL OR r.id>$1::uuid)
            AND NOT EXISTS (
              SELECT 1 FROM mission_request_projection active
               WHERE active.request_id=r.id AND active.work_cycle=r.work_cycle
                 AND active.parent_status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')
            )
            AND NOT EXISTS (
              SELECT 1 FROM resolution_intent aborted WHERE aborted.request_id=r.id AND aborted.work_cycle=r.work_cycle
               AND aborted.kind='RESOLUTION' AND aborted.state='ABORTED'
            )
          ORDER BY r.id LIMIT $2`, [this.automaticCursor, automaticBatchSize],
      ) as AutomaticResolutionCandidate[];
      // Rotate past blocked records so they are retried without starving later candidates.
      this.automaticCursor = candidates.length === automaticBatchSize ? candidates.at(-1)!.id : null;
      for (const candidate of candidates) {
        try { await this.resolutions.autoResolve(candidate); }
        catch (error) {
          const code = error instanceof AppError ? error.code : 'UNEXPECTED';
          this.logger.warn(`Automatic resolution deferred (${code}) for request ${candidate.id}`);
        }
      }
    } catch (error) {
      const code = error instanceof AppError ? error.code : 'UNEXPECTED';
      this.logger.error(`Resolution recovery scan failed (${code})`);
    } finally {
      if (locked) await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [jobName]).catch(() => undefined);
      await runner.release().catch(() => undefined);
    }
  }

  private scheduleNext(): void {
    if (!this.active) return;
    const jitter = 0.8 + Math.random() * 0.4;
    this.timer = setTimeout(() => {
      void this.runOnce().finally(() => this.scheduleNext());
    }, Math.round(intervalMs * jitter));
    this.timer.unref();
  }
}
