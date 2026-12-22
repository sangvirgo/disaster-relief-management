import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { DataSource } from 'typeorm';
import { aiInputHash, buildAiAssessmentInput, type AiAssessmentFacts } from './ai-risk';
import { ADVISORY_PROMPT_VERSION, advisoryPromptVersion, aiAssessmentHash, enqueueAiAdvisory, isAiAdvisoryFresh, loadAssessmentFacts } from './ai-advisory-input';
import {
  geminiOutcomeForStatus, recordAiAdvisoryResult, recordGeminiAttempt, setAiFallbackConfigured, setGeminiCooldown, type AiAdvisorySource,
} from '@c48/technical';
import { getGeminiApiKeys, hasGeminiApiKeys } from './gemini-api-keys';
import { callOllamaJson, getOllamaFallbackConfig, hedgeWithFallback, OllamaCallError, preloadOllama, type OllamaTiming } from '@c48/technical/ai/ollama-json-client';
import { AiConsoleSettings, consoleError, type AiProvider, type AiSettings } from './ai-console-settings';
import { WeatherService } from '../weather/weather.service';
import { isRelief, reliefInput } from './relief-priority';
import { instructions } from './ai-advisory-prompts';
import { advisorySchema, assess, responseSchema, validatedFacts, validatedNarrative, weatherImpactFor } from './tiered-v2';
import type { TriageCase } from './triage-policy';
interface AdvisoryJob {
  id: string;
  request_id: string;
  input_hash: string;
  attempts: number;
  claim_token: string;
  request_version: number;
  workCycle: number;
  latest_id: string;
  model: string;
  incidentCategoryCode: string;
  description: string | null;
  reliefItemsText?: string | null;
  peopleAffected: number | null;
  childrenCount: number | null;
  elderlyCount: number | null;
  reporterDeclaredDanger: boolean;
  needsRescue: boolean;
  needsReliefSupplies: boolean;
  latitude: number | null;
  longitude: number | null;
  requestStatus: string;
  receivedAt: Date | string;
  recentFactUpdate: boolean;
}

/** An open request with its latest advisory (null columns when it has none). */
interface OpenRequestRow extends AiAssessmentFacts {
  open_request_id: string;
  workCycle: number;
  advisory_id: string | null;
  status: string | null;
  prompt_version: string | null;
  retry_due: boolean | null;
}

type ComparisonModel = { provider: AiProvider; model: string };
type ComparisonSource = 'manual' | 'shadow' | 'benchmark' | 'warmup';
type Observation = { candidate: ComparisonModel; latencyMs: number; value: Record<string, unknown>; timing?: OllamaTiming };
type ComparisonError = 'AI_INVALID_OUTPUT' | 'AI_PROVIDER_ERROR' | 'AI_DAILY_LIMIT'
  | 'AI_OLLAMA_TIMEOUT' | 'AI_OLLAMA_NETWORK' | 'AI_OLLAMA_HTTP';
type ObserveExtraction = (observation: Observation) => void;
type ComparisonInput = { requestId: string; advisoryHash: string; text: string };

const GEMINI_ADVISORY_OUTPUT_TOKENS = 2048;
const OLLAMA_COMPARISON_TIMEOUT_MS = 240_000;
const MAX_QUEUED_COMPARISONS = 500;
const BACKFILL_BATCH = 10;

function advisoryPrompt(text: string): string {
  return `Dữ kiện SOS:\n${text}`;
}

function inputFor(text: string): TriageCase {
  const input = JSON.parse(text) as { sos?: TriageCase; relief?: TriageCase; reporter_declared_danger?: boolean };
  return input.relief ? {...input.relief,reporter_declared_danger:!!input.reporter_declared_danger} : input.sos ?? {};
}

function normalizeExtraction(value: unknown, text: string): Record<string, unknown> | null {
  const input = inputFor(text);
  const facts = validatedFacts(value, input);
  if (!facts) return null;
  // summary and weather_impact are shown to the coordinator only; the priority comes from the facts alone.
  const weather = (JSON.parse(text) as { weather?: unknown }).weather;
  const narrative = validatedNarrative(value);
  const impact = weatherImpactFor(narrative.weather_impact, weather);
  const assessed = assess(input, facts);
  return {
    ...assessed,
    ...(narrative.summary ? { summary: narrative.summary } : {}),
    ...(impact ? { weather_impact: impact } : {}),
  };
}

function geminiRequest(text: string): string {
  return JSON.stringify({
    systemInstruction: { parts: [{ text: instructions }] },
    contents: [{ role: 'user', parts: [{ text: advisoryPrompt(text) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema, temperature: 0, maxOutputTokens: GEMINI_ADVISORY_OUTPUT_TOKENS },
  });
}

function ollamaAdvisoryPrompt(text: string) {
  const weather = (JSON.parse(text) as { weather?: unknown }).weather;
  const hasWeather = typeof weather === 'object' && weather !== null;
  return { prompt: advisoryPrompt(text), systemPrompt: instructions, responseSchema: advisorySchema(hasWeather), maxOutputTokens: GEMINI_ADVISORY_OUTPUT_TOKENS };
}

async function runOllamaComparisonPhase<T>(call: (timeoutMs: number) => Promise<T>): Promise<T> {
  const deadline = performance.now() + OLLAMA_COMPARISON_TIMEOUT_MS;
  try {
    return await call(OLLAMA_COMPARISON_TIMEOUT_MS);
  } catch (error) {
    const retryDelayMs = 750;
    if (!(error instanceof OllamaCallError && error.kind === 'HTTP' &&
        error.status !== null && [500, 502, 503, 504].includes(error.status)) ||
        deadline - performance.now() <= retryDelayMs) throw error;
    await delay(retryDelayMs);
    const remainingMs = Math.floor(deadline - performance.now());
    if (remainingMs <= 0) throw error;
    return call(remainingMs);
  }
}

function maxRetries(): number {
  const value = process.env.GEMINI_MAX_RETRIES;
  if (value === undefined) return 1;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 1;
}

function backfillEnabled(): boolean {
  return process.env.GEMINI_BACKFILL_OPEN_REQUESTS === 'true';
}

function dailyCallLimit(): number {
  const parsed = Number(process.env.GEMINI_DAILY_CALL_LIMIT ?? '0');
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function retryDelaySeconds(attempt: number): number {
  return Math.min(900, 30 * 4 ** Math.max(0, attempt - 1));
}

class GeminiInvalidJson extends Error {
  constructor(readonly reason: 'OUTPUT_JSON' | 'GEMINI_MAX_TOKENS' | 'GEMINI_NO_TEXT') {
    super('AI_INVALID_OUTPUT');
  }
}

const batchResponseSchema = {
  type: 'OBJECT',
  properties: {
    results: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { id: { type: 'STRING' }, ...responseSchema.properties },
        required: ['id', ...responseSchema.required],
      },
    },
  },
  required: ['results'],
};

/** Second Gemini model tried with the same keys when the primary model fails (separate per-model quota). */
function geminiBackupModel(primary: string): string | null {
  const value = process.env.GEMINI_BACKUP_MODEL?.trim();
  return value && value !== primary ? value : null;
}

/** A job that already failed this many times goes straight to the local fallback instead of Gemini. */
function fallbackAfterFailures(): number {
  const parsed = Number(process.env.AI_FALLBACK_AFTER_FAILURES ?? '1');
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 1;
}

/**
 * AI_PROVIDER=ollama sends every advisory to the local Ollama model only (no Gemini call, no Gemini quota used), so
 * models can be compared by changing OLLAMA_MODEL. Any other value keeps Gemini primary with Ollama as the fallback.
 */
function ollamaOnly(): boolean {
  return process.env.AI_PROVIDER?.trim().toLowerCase() === 'ollama';
}

function sourceOf(value: Record<string, unknown>): AiAdvisorySource {
  if (value.ai_source === 'FALLBACK') return 'ollama';
  return value.ai_source === 'GEMINI_BACKUP' ? 'gemini_backup' : 'gemini_primary';
}

function batchSize(): number {
  const parsed = Number(process.env.GEMINI_BATCH_SIZE ?? '5');
  return Number.isSafeInteger(parsed) && parsed >= 1 ? Math.min(parsed, 10) : 5;
}

function providerFailure(error: unknown): Error {
  if (error instanceof Error && error.message === 'AI_INVALID_OUTPUT') return error;
  if (error instanceof SyntaxError) return new Error('AI_INVALID_OUTPUT');
  if (error instanceof Error && /^AI_PROVIDER_(?:RETRYABLE|ERROR):\d{3}$/u.test(error.message)) return error;
  return new Error('AI_PROVIDER_RETRYABLE:NETWORK');
}

@Injectable()
export class AiAdvisoryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiAdvisoryService.name);
  private timer?: NodeJS.Timeout;
  private backfillTimer?: NodeJS.Timeout;
  private running = false;
  /** Per Gemini model: no call until this time after a 429 (15 min) or 503 (1 min). */
  private readonly modelCooldownUntil = new Map<string, number>();
  /** Local fallback model (Ollama); null when OLLAMA_BASE_URL or OLLAMA_MODEL is empty. */
  private fallback = getOllamaFallbackConfig();
  private activeSettings?: AiSettings;
  private readonly comparisonRuns = new Set<string>();
  private cancelRequested = false;

  private ollamaOnly(): boolean {
    return this.activeSettings ? this.activeSettings.provider === 'ollama' : ollamaOnly();
  }

  constructor(@InjectDataSource() private readonly dataSource: DataSource, private readonly weather?: WeatherService,
    @Optional() private readonly consoleSettings?: AiConsoleSettings) {
    setAiFallbackConfigured(this.fallback !== null);
    if (ollamaOnly() && !this.fallback) this.logger.warn('AI_PROVIDER_OLLAMA_NOT_CONFIGURED');
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.processOne(), 2_000);
    this.timer.unref();
    if (backfillEnabled()) {
      this.backfillTimer = setInterval(() => void this.backfillOpenRequests(), 60_000);
      this.backfillTimer.unref();
      void this.backfillOpenRequests();
    }
    void this.pruneQueue().then(() => this.processOne());
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.backfillTimer) clearInterval(this.backfillTimer);
  }

  /**
   * Leaves no open request without an assessment. Every minute, up to ten requests whose latest advisory is missing,
   * outdated, skipped or failed are queued again. A failed one waits as long as it has already been failing (at least
   * one minute, at most one hour), so an outage or a bad answer never blocks an SOS for good and never floods the
   * provider. Advisory only: a coordinator still reviews every result.
   */
  private async backfillOpenRequests(): Promise<void> {
    if (!(await this.providerConfigured())) return;
    try {
      const rows = await this.dataSource.query(
        `SELECT r.id AS open_request_id,r.work_cycle AS "workCycle",r.incident_category_code AS "incidentCategoryCode",r.description,
                r.relief_items_text AS "reliefItemsText",r.reporter_declared_danger AS "reporterDeclaredDanger",
                r.needs_rescue AS "needsRescue",r.needs_relief_supplies AS "needsReliefSupplies",
                s.people_affected AS "peopleAffected",s.children_count AS "childrenCount",s.elderly_count AS "elderlyCount",
                a.id AS advisory_id,a.status,a.prompt_version,a.request_version,a.input_hash,
                a.review_status IS NULL AND COALESCE(a.completed_at,a.created_at)
                  <= now()-LEAST(interval '1 hour',GREATEST(interval '1 minute',a.completed_at-a.created_at)) AS retry_due
           FROM assistance_request r JOIN request_subject s ON s.request_id=r.id
           LEFT JOIN LATERAL (SELECT * FROM ai_advisory WHERE request_id=r.id ORDER BY created_at DESC,id DESC LIMIT 1) a ON true
          WHERE r.status NOT IN ('RESOLVED','CLOSED','CANCELLED','REJECTED','DUPLICATE','RESOLVING')
          ORDER BY r.received_at DESC`,
      ) as OpenRequestRow[];
      let queued = 0;
      for (const row of rows) {
        if (queued >= BACKFILL_BATCH) break;
        const current = row.advisory_id !== null && row.prompt_version === advisoryPromptVersion(row)
          && isAiAdvisoryFresh(row as unknown as Record<string, unknown>, row, row.workCycle);
        if (current && row.status !== 'SKIPPED' && !(row.status === 'FAILED' && row.retry_due)) continue;
        try {
          if (current ? await this.requeue(row.advisory_id!) : await enqueueAiAdvisory(this.dataSource, row.open_request_id)) queued++;
        } catch {
          // One bad record must not stop the others.
          this.logger.warn('AI_ADVISORY_BACKFILL_FAILED', `request:${row.open_request_id}`);
        }
      }
    } catch {
      this.logger.warn('AI_ADVISORY_BACKFILL_FAILED');
    }
  }

  private async requeue(advisoryId: string): Promise<boolean> {
    const rows = await this.dataSource.query(
      `WITH requeued AS (
         UPDATE ai_advisory SET status='QUEUED',attempts=0,error_code=NULL,completed_at=NULL,extracted_json=NULL,lease_until=NULL,claim_token=NULL
          WHERE id=$1 AND status IN ('SKIPPED','FAILED') AND review_status IS NULL RETURNING id
       ) SELECT id FROM requeued`, [advisoryId],
    ) as Array<{ id: string }>;
    return rows.length > 0;
  }

  private async providerConfigured(): Promise<boolean> {
    try {
      const current = await this.consoleSettings?.current();
      const local = current ? current.provider === 'ollama' : ollamaOnly();
      return local ? (current ? this.consoleSettings?.ollama(current.model) : this.fallback) != null : getGeminiApiKeys().length > 0;
    } catch {
      this.logger.warn('AI_PROVIDER_CONFIG_UNAVAILABLE');
      return false;
    }
  }

  private async pruneQueue(): Promise<void> {
    if (!(await this.providerConfigured())) return;
    try {
      if (dailyCallLimit() === 0) {
        await this.dataSource.query(
          "UPDATE ai_advisory SET lease_until=NULL WHERE status='QUEUED' AND attempts=0 AND lease_until>now()+interval '1 hour'",
        );
      }
      await this.dataSource.query(
        `UPDATE ai_advisory a SET status='SKIPPED',error_code=NULL,completed_at=now(),lease_until=NULL
           FROM assistance_request r
          WHERE a.request_id=r.id AND a.status='QUEUED'
            AND (r.status IN ('RESOLVED','CLOSED','CANCELLED','REJECTED','DUPLICATE','RESOLVING')
              OR (NOT $1::boolean AND r.received_at<now()-interval '24 hours'
                AND NOT EXISTS (SELECT 1 FROM request_event e WHERE e.request_id=r.id
                  AND e.event_type IN ('REPORTER_SUPPLEMENT','SUPPLEMENT_REVIEW','REQUEST_VERIFIED','REQUEST_REOPENED','AI_ADVISORY_REQUESTED')
                  AND e.occurred_at>=now()-interval '24 hours')))`, [backfillEnabled()]);
    } catch {
      this.logger.warn('AI_ADVISORY_PRUNE_FAILED');
    }
  }

  /** Gemini models in order (primary, then backup), without the ones cooling down. */
  private geminiModels(primary: string): string[] {
    const now = Date.now();
    const models = [primary, geminiBackupModel(primary)].filter((model): model is string => model !== null);
    for (const model of models) setGeminiCooldown(model, (this.modelCooldownUntil.get(model) ?? 0) > now);
    return models.filter((model) => (this.modelCooldownUntil.get(model) ?? 0) <= now);
  }

  private async processOne(): Promise<void> {
    // When every Gemini model cools down after 429/503, the local fallback (when configured) serves one job at a time.
    // AI_PROVIDER=ollama behaves as if every Gemini model were cooling down permanently.
    if (this.running) return;
    this.running = true;
    try {
      if (this.consoleSettings) {
        const settings = await this.consoleSettings.current();
        if (settings.provider === 'ollama' && this.activeSettings?.provider !== 'ollama') {
          await this.dataSource.query("UPDATE ai_advisory SET lease_until=NULL WHERE status='QUEUED' AND lease_until>now()+interval '15 minutes'");
        }
        this.activeSettings = settings;
        this.fallback = this.consoleSettings.ollama(this.activeSettings.model);
        setAiFallbackConfigured(this.fallback !== null);
      }
      const allCooling = this.ollamaOnly() || this.geminiModels(process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite').length === 0;
      if (allCooling && !this.fallback) return;
      const jobs = allCooling ? await this.claimJob(true).then((job) => (job ? [job] : [])) : await this.claimBatch();
      if (!jobs.length) return;
      const outcomes = await this.runBatch(jobs, allCooling || this.straightToFallback(jobs));
      for (const [index, job] of jobs.entries()) await this.settle(job, outcomes[index]!);
    } catch {
      this.logger.warn('AI_ADVISORY_CLAIM_FAILED');
    } finally {
      this.running = false;
    }
  }

  /** The first job reserves the provider call; queued neighbours ride along in the same Gemini request. */
  private async claimBatch(): Promise<AdvisoryJob[]> {
    const first = await this.claimJob();
    if (!first) return [];
    const jobs = [first];
    if (isRelief(first) || this.straightToFallback(jobs) || this.activeSettings?.shadow_enabled) return jobs;
    while (jobs.length < batchSize()) {
      const next = await this.claimJob(true, true);
      if (!next || jobs.some((job) => job.id === next.id)) break;
      jobs.push(next);
    }
    return jobs;
  }

  /** One job whose earlier attempts already failed AI_FALLBACK_AFTER_FAILURES times skips Gemini. */
  private straightToFallback(jobs: AdvisoryJob[]): boolean {
    return this.fallback !== null && jobs.length === 1 && jobs[0]!.attempts - 1 >= fallbackAfterFailures();
  }

  private async runBatch(jobs: AdvisoryJob[], fallbackOnly = false): Promise<Array<Record<string, unknown> | Error>> {
    try {
      const weathers = await Promise.all(jobs.map((job) => isRelief(job) ? null : this.weatherContext(job)));
      const texts = jobs.map((job, index) => isRelief(job) ? JSON.stringify({ relief: reliefInput(job), reporter_declared_danger: job.reporterDeclaredDanger })
        : JSON.stringify({ sos: buildAiAssessmentInput(job), weather: weathers[index] }));
      const observations: Observation[] = [];
      const observe: ObserveExtraction | undefined = this.activeSettings?.shadow_enabled
        ? (observation) => { observations.push(observation); }
        : undefined;
      const values: Array<Record<string, unknown> | Error> = fallbackOnly
        ? [await this.fallbackExtract(texts[0]!, undefined, observe)]
        : jobs.length === 1
          ? [await this.extract(jobs[0]!, texts[0]!, observe)]
          : await this.extractBatch(jobs, texts);
      if (!isRelief(jobs[0]!) && this.consoleSettings && this.activeSettings?.shadow_enabled && this.comparisonRuns.size === 0) {
        const job = jobs[0]!;
        const source = values[0] && !(values[0] instanceof Error) ? sourceOf(values[0]) : 'none';
        const primary = this.activeSettings.provider === 'ollama' && source === 'ollama'
          ? observations.find(({ candidate }) => candidate.provider === 'ollama')
          : this.activeSettings.provider === 'gemini' && source === 'gemini_primary'
            ? observations.find(({ candidate }) => candidate.provider === 'gemini' && candidate.model === job.model)
            : undefined;
        const alternate = this.consoleSettings.shadowModel(this.activeSettings);
        if (primary && alternate) {
          const input = { requestId: job.request_id, advisoryHash: job.input_hash, text: texts[0]! };
          this.beginComparison(async () => input, [primary.candidate, { provider: 'ollama', model: alternate }], 'shadow', primary);
        }
      }
      return values.map((value, index) => {
        if (value instanceof Error) return value;
        return { ...value, weather_context: weathers[index] };
      });
    } catch (error) {
      return jobs.map(() => (error instanceof Error ? error : new Error('AI_PROVIDER_RETRYABLE:NETWORK')));
    }
  }

  private async settle(job: AdvisoryJob, outcome: Record<string, unknown> | Error): Promise<void> {
    if (!(outcome instanceof Error)) {
      // A result from the Gemini backup or the local fallback records that model, so the coordinator view can label it.
      const source = sourceOf(outcome);
      const model = source === 'ollama' ? this.fallback?.model ?? null
        : source === 'gemini_backup' ? geminiBackupModel(job.model) : null;
      recordAiAdvisoryResult(source, 'completed');
      await this.persistResult(job.id,
        `UPDATE ai_advisory SET status='COMPLETED',extracted_json=$2::jsonb,error_code=NULL,completed_at=now(),lease_until=NULL,claim_token=NULL,
                model=COALESCE($4,model)
          WHERE id=$1 AND status='PROCESSING' AND claim_token=$3 AND lease_until>now()`, [job.id, JSON.stringify(outcome), job.claim_token, model]);
      return;
    }
    const error = outcome;
    const invalidOutput = error.message === 'AI_INVALID_OUTPUT';
    const code = invalidOutput ? 'AI_INVALID_OUTPUT' : 'AI_PROVIDER_ERROR';
    const providerStatus = /^AI_PROVIDER_(?:RETRYABLE|ERROR):(\d{3}|NETWORK)$/u.exec(error.message)?.[1];
    const retryableProviderError = error.message.startsWith('AI_PROVIDER_RETRYABLE:');
    if (retryableProviderError && job.attempts <= maxRetries()) {
      recordAiAdvisoryResult('none', 'retry_scheduled');
      const delaySeconds = retryDelaySeconds(job.attempts);
      this.logger.warn(
        invalidOutput ? 'AI_INVALID_OUTPUT_RETRY_SCHEDULED' : 'AI_PROVIDER_RETRY_SCHEDULED',
        `job:${job.id} attempt:${job.attempts} delay_seconds:${delaySeconds}${invalidOutput ? '' : ` provider_status:${providerStatus ?? 'UNKNOWN'}`}`,
      );
      await this.persistResult(job.id,
        `UPDATE ai_advisory SET status='QUEUED',error_code=NULL,completed_at=NULL,lease_until=now()+($2 * interval '1 second'),claim_token=NULL
          WHERE id=$1 AND status='PROCESSING' AND claim_token=$3 AND lease_until>now()`, [job.id, delaySeconds, job.claim_token]);
      return;
    }
    this.logger.warn(code, providerStatus ? `job:${job.id} provider_status:${providerStatus}` : `job:${job.id}`);
    recordAiAdvisoryResult('none', 'failed');
    await this.persistResult(job.id,
      `UPDATE ai_advisory SET status='FAILED',error_code=$2,completed_at=now(),lease_until=NULL,claim_token=NULL
        WHERE id=$1 AND status='PROCESSING' AND claim_token=$3 AND lease_until>now()`, [job.id, code, job.claim_token]);
  }

  /** A Gemini quota (429) or overload (503) pauses that model only; the backup model and the fallback keep serving. */
  private noteProviderFailure(model: string, error: Error): void {
    const providerStatus = /^AI_PROVIDER_(?:RETRYABLE|ERROR):(\d{3}|NETWORK)$/u.exec(error.message)?.[1];
    const pauseMs = providerStatus === '429' ? 15 * 60_000 : providerStatus === '503' ? 60_000 : 0;
    if (!pauseMs) return;
    this.modelCooldownUntil.set(model, Date.now() + pauseMs);
    setGeminiCooldown(model, true);
  }

  /**
   * Runs `call` on the primary Gemini model, then on the backup model when the primary fails (quota, outage, invalid
   * output). The value names the model that answered. Throws the last error when every model fails.
   */
  private async withGeminiModels<T>(primaryModel: string, call: (model: string) => Promise<T>): Promise<{ value: T; model: string }> {
    const models = this.geminiModels(primaryModel);
    if (!models.length) throw new Error('AI_PROVIDER_RETRYABLE:503');
    let lastError: Error = new Error('AI_PROVIDER_RETRYABLE:503');
    for (const model of models) {
      try {
        return { value: await call(model), model };
      } catch (error) {
        lastError = providerFailure(error);
        this.noteProviderFailure(model, lastError);
      }
    }
    throw lastError;
  }

  private async persistResult(jobId: string, sql: string, parameters: unknown[]): Promise<void> {
    // Provider retries are explicit queued attempts. If result persistence keeps failing,
    // the lease expires and claimJob marks the abandoned attempt failed without replaying it.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.dataSource.query(sql, parameters);
        return;
      } catch {
        this.logger.warn('AI_ADVISORY_PERSIST_FAILED', `job:${jobId}`);
      }
    }
  }

  private async claimJob(sharesProviderCall = false, rescueOnly = false): Promise<AdvisoryJob | undefined> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE ai_advisory
            SET status=CASE WHEN attempts<=$1 THEN 'QUEUED' ELSE 'FAILED' END,
                error_code=CASE WHEN attempts<=$1 THEN NULL ELSE 'AI_PROVIDER_ERROR' END,
                completed_at=CASE WHEN attempts<=$1 THEN NULL ELSE now() END,
                lease_until=CASE WHEN attempts<=$1
                  THEN now()+(LEAST(900,30*POWER(4,GREATEST(0,attempts-1)))*interval '1 second')
                  ELSE NULL END,
                claim_token=NULL
          WHERE status='PROCESSING' AND lease_until<now()`, [maxRetries()],
      );
      const rows = await manager.query(
        `SELECT a.id,a.request_id,a.input_hash,a.attempts,a.model,a.request_version,r.work_cycle AS "workCycle",
                  (SELECT id FROM ai_advisory WHERE request_id=a.request_id ORDER BY created_at DESC,id DESC LIMIT 1) AS latest_id,
                  r.incident_category_code AS "incidentCategoryCode",r.description,r.relief_items_text AS "reliefItemsText",r.status AS "requestStatus",
                  r.received_at AS "receivedAt",
                  EXISTS (SELECT 1 FROM request_event e WHERE e.request_id=r.id
                    AND e.event_type IN ('REPORTER_SUPPLEMENT','SUPPLEMENT_REVIEW','REQUEST_VERIFIED','REQUEST_REOPENED','AI_ADVISORY_REQUESTED')
                    AND e.occurred_at>=now()-interval '24 hours') AS "recentFactUpdate",
                  s.people_affected AS "peopleAffected",s.children_count AS "childrenCount",
                  s.elderly_count AS "elderlyCount",r.reporter_declared_danger AS "reporterDeclaredDanger",
                  r.needs_rescue AS "needsRescue",r.needs_relief_supplies AS "needsReliefSupplies",
                  ST_Y(s.location::geometry) AS latitude,ST_X(s.location::geometry) AS longitude
           FROM ai_advisory a JOIN assistance_request r ON r.id=a.request_id
           JOIN request_subject s ON s.request_id=r.id
          WHERE a.status='QUEUED' ${rescueOnly ? 'AND (COALESCE(r.needs_rescue,false) OR NOT r.needs_relief_supplies)' : ''}
            AND (a.lease_until IS NULL OR a.lease_until<=now())
          ORDER BY CASE WHEN r.received_at>=now()-interval '24 hours' THEN 0 ELSE 1 END,
                   a.created_at DESC,a.id DESC FOR UPDATE OF a SKIP LOCKED LIMIT 1`,
      ) as AdvisoryJob[];
      const job = rows[0];
      if (!job) return undefined;
      let apiKeys: string[];
      try {
        apiKeys = this.ollamaOnly() ? [] : getGeminiApiKeys();
      } catch {
        this.logger.warn('GEMINI_API_KEYS_INVALID');
        await manager.query("UPDATE ai_advisory SET status='SKIPPED',error_code='AI_DISABLED',completed_at=now() WHERE id=$1", [job.id]);
        return undefined;
      }
      if (!this.ollamaOnly() && !apiKeys.length) {
        await manager.query("UPDATE ai_advisory SET status='SKIPPED',error_code='AI_DISABLED',completed_at=now() WHERE id=$1", [job.id]);
        return undefined;
      }
      if (job.latest_id !== job.id || !isAiAdvisoryFresh(job as unknown as Record<string, unknown>, job, job.workCycle)) {
        await manager.query("UPDATE ai_advisory SET status='SKIPPED',completed_at=now() WHERE id=$1", [job.id]);
        return undefined;
      }
      const oldUnchangedRequest = !backfillEnabled() && job.receivedAt && Date.now() - new Date(job.receivedAt).getTime() > 24 * 60 * 60_000
        && !job.recentFactUpdate;
      if (['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE', 'RESOLVING'].includes(job.requestStatus)
        || oldUnchangedRequest) {
        await manager.query("UPDATE ai_advisory SET status='SKIPPED',error_code=NULL,completed_at=now() WHERE id=$1", [job.id]);
        return undefined;
      }
      if (!sharesProviderCall) {
        if (!(await this.reserveGeminiCall(manager))) {
          await manager.query(
            `UPDATE ai_advisory SET lease_until=(date_trunc('day',timezone('America/Los_Angeles',now()))+interval '1 day') AT TIME ZONE 'America/Los_Angeles'
              WHERE id=$1 AND status='QUEUED'`, [job.id],
          );
          this.logger.warn('AI_DAILY_LIMIT_RETRY_SCHEDULED', `job:${job.id}`);
          return undefined;
        }
      }
      const claimToken = randomUUID();
      await manager.query(
        "UPDATE ai_advisory SET status='PROCESSING',attempts=attempts+1,risk_score=NULL,prompt_version=$4,lease_until=now()+($3 * interval '1 second'),claim_token=$2 WHERE id=$1 AND status='QUEUED'",
        [job.id, claimToken, this.leaseSeconds(), advisoryPromptVersion(job)],
      );
      job.attempts = Number(job.attempts) + 1;
      job.claim_token = claimToken;
      return job;
    });
  }

  private async reserveGeminiCall(manager: Pick<DataSource, 'query'>): Promise<boolean> {
    const usage = await manager.query(
      `INSERT INTO ai_daily_usage (usage_date,calls)
       VALUES (date(timezone('America/Los_Angeles',now())),1)
       ON CONFLICT (usage_date) DO UPDATE SET calls=ai_daily_usage.calls+1,updated_at=now()
       WHERE ($1=0 OR ai_daily_usage.calls<$1) RETURNING calls`, [dailyCallLimit()],
    ) as Array<{ calls: number }>;
    return usage.length > 0;
  }

  geminiComparisonModels(): string[] {
    const primary = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
    return [primary, geminiBackupModel(primary)].filter((model): model is string => model !== null);
  }

  private defaultComparisonModels(settings: AiSettings): ComparisonModel[] {
    const gemini: ComparisonModel = { provider: 'gemini', model: this.geminiComparisonModels()[0]! };
    const ollama: ComparisonModel = { provider: 'ollama', model: settings.model ?? '' };
    return settings.provider === 'ollama' ? [ollama, gemini] : [gemini, ollama];
  }

  private async comparisonModels(requested: unknown): Promise<ComparisonModel[]> {
    const settings = this.consoleSettings;
    if (!settings) throw consoleError('AI_CONSOLE_UNAVAILABLE', 503, 'Bảng điều khiển AI chưa sẵn sàng.');
    const current = await settings.current();
    const defaults = this.defaultComparisonModels(current);
    let models = defaults;
    if (requested !== undefined) {
      if (!Array.isArray(requested) || requested.length !== 2) {
        throw consoleError('AI_COMPARISON_MODELS_INVALID', 400, 'Hãy chọn đúng hai mô hình để so sánh.');
      }
      const geminiModels = this.geminiComparisonModels();
      models = requested.map((item: unknown): ComparisonModel => {
        if (item && typeof item === 'object') {
          const { provider, model } = item as Record<string, unknown>;
          if (provider === 'ollama') return { provider, model: settings.requireModel(model) };
          if (provider === 'gemini' && typeof model === 'string' && geminiModels.includes(model)) return { provider, model };
        }
        throw consoleError('AI_COMPARISON_MODELS_INVALID', 400, 'Mô hình so sánh không hợp lệ.');
      });
    }
    if (models[0]!.model === models[1]!.model && models[0]!.provider === models[1]!.provider) {
      throw consoleError('AI_COMPARISON_MODELS_INVALID', 400, 'Hãy chọn hai mô hình khác nhau.');
    }
    for (const { provider, model } of models) {
      if ((provider === 'ollama' && (!settings.models.includes(model) || !settings.ollama(model)))
          || (provider === 'gemini' && !hasGeminiApiKeys())) {
        throw consoleError('AI_COMPARISON_PROVIDER_UNAVAILABLE', 409, 'Chưa cấu hình đủ hai mô hình để so sánh.');
      }
    }
    this.requireIdleComparison();
    await settings.requireInstalledOllamaModels(models.filter(({ provider }) => provider === 'ollama').map(({ model }) => model));
    return models;
  }

  private requireIdleComparison(): void {
    if (this.comparisonRuns.size) throw consoleError('AI_COMPARISON_BUSY', 409, 'Đang có lượt so sánh khác. Vui lòng thử lại sau.');
  }

  async startComparison(requestId: string, requested: unknown, actor: string, warmup = false): Promise<string> {
    const models = await this.comparisonModels(requested);
    const exists = await this.dataSource.query('SELECT 1 FROM assistance_request WHERE id=$1', [requestId]) as unknown[];
    if (!exists.length) throw consoleError('AI_COMPARISON_SOS_NOT_FOUND', 404, 'Không tìm thấy yêu cầu SOS.');
    this.requireIdleComparison();
    return this.beginComparison(() => this.comparisonInput(requestId), models, actor === 'host' ? warmup ? 'warmup' : 'benchmark' : 'manual');
  }

  async startRecentComparisons(count: number, intervalSeconds: number, requested: unknown, actor: string) {
    const models = await this.comparisonModels(requested);
    const requests = await this.dataSource.query(
      'SELECT id FROM assistance_request ORDER BY received_at DESC, id DESC LIMIT $1', [count],
    ) as Array<{ id: string }>;
    if (!requests.length) throw consoleError('AI_COMPARISON_SOS_NOT_FOUND', 404, 'Chưa có SOS để so sánh.');
    return this.queueRequests(requests, models, intervalSeconds, actor);
  }

  /**
   * Queue every SOS that has no measured result for both models with the current prompt, newest first. Provider
   * failures do not count as measured, so running this again resumes an interrupted or rate-limited queue.
   */
  async startPendingComparisons(intervalSeconds: number, requested: unknown, actor: string) {
    const models = await this.comparisonModels(requested);
    const requests = await this.dataSource.query(
      `SELECT r.id FROM assistance_request r
        WHERE EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS m(provider text, model text)
          WHERE NOT EXISTS (SELECT 1 FROM ai_advisory_comparison c
            WHERE c.request_id=r.id AND c.prompt_version=$1 AND c.provider=m.provider AND c.model=m.model
              AND c.source<>'warmup' AND (c.status='COMPLETED' OR c.error_code='AI_INVALID_OUTPUT')))
        ORDER BY r.received_at DESC, r.id DESC LIMIT $3`,
      [ADVISORY_PROMPT_VERSION, JSON.stringify(models), MAX_QUEUED_COMPARISONS],
    ) as Array<{ id: string }>;
    if (!requests.length) {
      throw consoleError('AI_COMPARISON_NOTHING_PENDING', 409, 'Mọi SOS đã được so sánh bằng prompt hiện tại.');
    }
    return this.queueRequests(requests, models, intervalSeconds, actor);
  }

  /** Stop after the pair that is running now; stored results are kept. */
  cancelComparisons(): number {
    const pending = this.comparisonRuns.size;
    if (pending) this.cancelRequested = true;
    return pending;
  }

  private queueRequests(requests: Array<{ id: string }>, models: ComparisonModel[], intervalSeconds: number, actor: string) {
    this.requireIdleComparison();
    const runs = requests.map(({ id }) => ({ runId: randomUUID(), input: () => this.comparisonInput(id) }));
    this.queueComparisons(runs, models, actor === 'host' ? 'benchmark' : 'manual', intervalSeconds * 1000);
    return { run_id: runs[0]!.runId, count: runs.length };
  }

  private async comparisonInput(requestId: string): Promise<ComparisonInput> {
    const facts = await loadAssessmentFacts(this.dataSource.manager, requestId);
    const history = await this.dataSource.query(
      'SELECT request_version, input_hash FROM ai_advisory WHERE request_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1',
      [requestId],
    ) as Array<{ request_version: number; input_hash: string }>;
    const advisory = history[0];
    const advisoryHash = advisory && isAiAdvisoryFresh(advisory, facts, facts.workCycle)
      ? advisory.input_hash : aiAssessmentHash(facts, facts.version, facts.workCycle);
    if (isRelief(facts)) return { requestId, advisoryHash, text: JSON.stringify({ relief: reliefInput(facts), reporter_declared_danger: facts.reporterDeclaredDanger }) };
    const weather = await this.weatherContext(facts);
    return { requestId, advisoryHash, text: JSON.stringify({ sos: buildAiAssessmentInput(facts), weather }) };
  }

  async readComparison(runId: string) {
    const results = await this.dataSource.query(
      `SELECT request_id, input_hash, provider, model, status, error_code, latency_ms, valid_extraction,
              counts_match_input, has_vietnamese, source, failure_reasons, provider_http_status,
              load_duration_ms, prompt_eval_duration_ms, eval_duration_ms, input_counts
         FROM ai_advisory_comparison WHERE run_id=$1 ORDER BY slot`, [runId],
    ) as Array<Record<string, unknown>>;
    if (results.length) return { status: 'COMPLETED', results };
    if (this.comparisonRuns.has(runId)) return { status: 'PROCESSING', results };
    throw consoleError('AI_COMPARISON_NOT_FOUND', 404, 'Không tìm thấy kết quả của lượt so sánh.');
  }

  private beginComparison(input: () => Promise<ComparisonInput>, models: ComparisonModel[], source: ComparisonSource, primary?: Observation): string {
    const runId = randomUUID();
    this.queueComparisons([{ runId, input }], models, source, 0, primary);
    return runId;
  }

  private queueComparisons(runs: Array<{ runId: string; input: () => Promise<ComparisonInput> }>,
    models: ComparisonModel[], source: ComparisonSource, intervalMs: number, primary?: Observation): void {
    for (const { runId } of runs) this.comparisonRuns.add(runId);
    void (async () => {
      for (const [index, { runId, input }] of runs.entries()) {
        if (index > 0 && intervalMs > 0 && !this.cancelRequested) await delay(intervalMs, undefined, { ref: false });
        if (this.cancelRequested) {
          this.comparisonRuns.delete(runId);
          continue;
        }
        try {
          await this.persistComparison(runId, await input(), models, source, primary);
        } catch {
          this.logger.warn('AI_COMPARISON_FAILED');
        } finally {
          this.comparisonRuns.delete(runId);
        }
      }
      this.cancelRequested = false;
    })();
  }

  private async persistComparison(runId: string, { requestId, advisoryHash, text }: ComparisonInput,
    models: ComparisonModel[], source: ComparisonSource, primary?: Observation): Promise<void> {
    const results = [];
    // Ollama loads one model at a time. Keeping the pair serial also avoids competing inference during measurement.
    if (primary) {
      results.push(this.comparisonResult(primary.candidate, text, primary.latencyMs, primary.value, { timing: primary.timing }));
      results.push(await this.measureComparison(models[1]!, text));
    } else {
      for (const model of models) results.push(await this.measureComparison(model, text));
    }
    const { people_affected, children_count, elderly_count } = inputFor(text);
    await this.dataSource.query(
      `INSERT INTO ai_advisory_comparison (run_id, slot, request_id, input_hash, advisory_input_hash, prompt_version, source,
           provider, model, status, error_code, latency_ms, extracted_json, valid_extraction, counts_match_input, has_vietnamese,
           failure_reasons, provider_http_status, load_duration_ms, prompt_eval_duration_ms, eval_duration_ms, input_counts)
       SELECT $1, result.slot, $2, $3, $4, $5, $6, result.provider, result.model, result.status, result.error_code,
           result.latency_ms, result.extracted_json, result.valid_extraction, result.counts_match_input, result.has_vietnamese,
           result.failure_reasons, result.provider_http_status, result.load_duration_ms, result.prompt_eval_duration_ms, result.eval_duration_ms, $8::jsonb
       FROM jsonb_to_recordset($7::jsonb) AS result(slot int, provider text, model text, status text, error_code text,
           latency_ms int, extracted_json jsonb, valid_extraction boolean, counts_match_input boolean, has_vietnamese boolean,
           failure_reasons text[], provider_http_status int, load_duration_ms int, prompt_eval_duration_ms int, eval_duration_ms int)`,
      [runId, requestId, aiInputHash(text), advisoryHash, ADVISORY_PROMPT_VERSION, source,
        JSON.stringify(results.map((result, index) => ({ ...result, slot: index + 1 }))),
        JSON.stringify({ people_affected, children_count, elderly_count })],
    );
  }

  private async measureComparison(candidate: ComparisonModel, text: string) {
    let startedAt: number | undefined;
    let stage: 'OLLAMA_PRELOAD' | 'OLLAMA_WARMUP' | undefined;
    let errorCode: ComparisonError | undefined;
    let httpStatus: number | null = null;
    let timing: OllamaTiming | undefined;
    let value: unknown;
    const reasons: string[] = [];
    try {
      if (candidate.provider === 'ollama') {
        const operationalConfig = this.consoleSettings?.ollama(candidate.model);
        if (!operationalConfig) throw new Error('AI_PROVIDER_ERROR');
        const request = ollamaAdvisoryPrompt(text);
        const config = (timeoutMs: number) => ({ ...operationalConfig, timeoutMs });
        stage = 'OLLAMA_PRELOAD';
        await runOllamaComparisonPhase((timeoutMs) => preloadOllama(config(timeoutMs)));
        stage = 'OLLAMA_WARMUP';
        await runOllamaComparisonPhase((timeoutMs) => callOllamaJson({ config: config(timeoutMs), ...request, warmup: true }));
        stage = undefined;
        startedAt = performance.now();
        value = await runOllamaComparisonPhase((timeoutMs) => callOllamaJson({
          config: config(timeoutMs), ...request, onTiming: (data) => { timing = data; },
        }));
      } else if (await this.reserveGeminiCall(this.dataSource.manager)) {
        startedAt = performance.now();
        value = await this.generate(candidate.model, geminiRequest(text), 15_000);
      } else {
        errorCode = 'AI_DAILY_LIMIT';
      }
    } catch (error) {
      if (stage) reasons.push(stage);
      if (error instanceof OllamaCallError && error.kind !== 'INVALID_OUTPUT') {
        errorCode = `AI_OLLAMA_${error.kind}`;
        httpStatus = error.status;
      } else if (error instanceof GeminiInvalidJson || error instanceof SyntaxError
          || (error instanceof OllamaCallError && error.kind === 'INVALID_OUTPUT')) {
        errorCode = 'AI_INVALID_OUTPUT';
        reasons.push(error instanceof GeminiInvalidJson ? error.reason : 'OUTPUT_JSON');
      } else {
        errorCode = 'AI_PROVIDER_ERROR';
      }
    }
    const latencyMs = startedAt === undefined ? 0 : Math.round(performance.now() - startedAt);
    return this.comparisonResult(candidate, text, latencyMs, value, { errorCode, reasons, httpStatus, timing });
  }

  private comparisonResult(candidate: ComparisonModel, text: string, latencyMs: number, value: unknown, details: {
    errorCode?: ComparisonError | undefined; reasons?: string[]; httpStatus?: number | null; timing?: OllamaTiming | undefined;
  } = {}) {
    const record = normalizeExtraction(value, text);
    const valid = record !== null;
    const reasons = details.errorCode ? details.reasons ?? [] : valid ? [] : ['OUTPUT_SCHEMA'];
    const errorCode = details.errorCode ?? (valid ? null : 'AI_INVALID_OUTPUT');
    return {
      ...candidate,
      status: errorCode ? 'FAILED' : 'COMPLETED',
      error_code: errorCode,
      latency_ms: latencyMs,
      extracted_json: record,
      valid_extraction: valid,
      counts_match_input: valid,
      has_vietnamese: valid,
      failure_reasons: reasons,
      provider_http_status: details.httpStatus ?? null,
      load_duration_ms: details.timing?.load_duration_ms ?? null,
      prompt_eval_duration_ms: details.timing?.prompt_eval_duration_ms ?? null,
      eval_duration_ms: details.timing?.eval_duration_ms ?? null,
    };
  }

  private async weatherContext(job: { latitude?: number | null; longitude?: number | null }): Promise<Record<string, unknown> | null> {
    if (!this.weather || job.latitude == null || job.longitude == null) return null;
    try {
      const [forecast, storm] = await Promise.all([
        this.weather.forecastAt(Number(job.latitude), Number(job.longitude)),
        this.weather.nearbyStorm(Number(job.latitude), Number(job.longitude)),
      ]);
      return {
        source: forecast.source, fetched_at: forecast.fetched_at, stale: forecast.stale,
        period: 'next_24_hours', rain_24h_mm: forecast.rain_24h_mm,
        peak_rain_1h_mm: forecast.peak_rain_1h_mm, max_gust_kmh: forecast.max_gust_kmh,
        temperature_c: forecast.temperature_c,
        alerts: forecast.alerts.map(({ code, level }) => ({ code, level })),
        ...(storm ? { nearby_storm: storm } : {}),
      };
    } catch {
      return null;
    }
  }

  /** Each Gemini model ends within 35 s; the fallback may run up to its own timeout after the hedge delay. */
  private leaseSeconds(): number {
    const gemini = geminiBackupModel(process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite') ? 80 : 45;
    return this.fallback ? gemini + Math.ceil((this.fallback.hedgeMs + this.fallback.timeoutMs) / 1000) : gemini;
  }

  private async extract(job: AdvisoryJob, text: string, observe?: ObserveExtraction): Promise<Record<string, unknown>> {
    const body = geminiRequest(text);
    const gemini = async (): Promise<Record<string, unknown>> => {
      const { value, model } = await this.withGeminiModels(job.model, async (model) => {
        const startedAt = performance.now();
        const raw = await this.generate(model, body, 15_000);
        const extracted = normalizeExtraction(raw, text);
        if (!extracted) throw new Error('AI_INVALID_OUTPUT');
        observe?.({ candidate: { provider: 'gemini', model }, latencyMs: Math.round(performance.now() - startedAt), value: raw as Record<string, unknown> });
        return extracted;
      });
      return model === job.model ? value : { ...value, ai_source: 'GEMINI_BACKUP' };
    };
    return (await hedgeWithFallback(gemini, this.fallbackCall(text, observe), this.fallback?.hedgeMs ?? 0)).value;
  }

  private fallbackCall(text: string, observe?: ObserveExtraction): ((signal: AbortSignal) => Promise<Record<string, unknown>>) | null {
    return this.fallback ? (signal) => this.fallbackExtract(text, signal, observe) : null;
  }

  /**
   * One SOS on the local fallback model, with its own shorter prompt and the same validation as Gemini. The result is
   * marked `ai_source: FALLBACK`; a coordinator still reviews it like any advisory.
   */
  private async fallbackExtract(text: string, signal?: AbortSignal, observe?: ObserveExtraction): Promise<Record<string, unknown>> {
    if (!this.fallback) throw new Error('AI_PROVIDER_ERROR:503');
    const startedAt = performance.now();
    let raw: unknown;
    let timing: OllamaTiming | undefined;
    try {
      raw = await callOllamaJson({
        config: this.fallback, signal, ...ollamaAdvisoryPrompt(text), onTiming: (data) => { timing = data; },
      });
    } catch (error) {
      throw new Error(error instanceof OllamaCallError && error.kind === 'INVALID_OUTPUT' ? 'AI_INVALID_OUTPUT' : 'AI_PROVIDER_RETRYABLE:NETWORK');
    }
    const value = normalizeExtraction(raw, text);
    if (!value) throw new Error('AI_INVALID_OUTPUT');
    observe?.({ candidate: { provider: 'ollama', model: this.fallback.model }, latencyMs: Math.round(performance.now() - startedAt), value: raw as Record<string, unknown>, ...(timing ? { timing } : {}) });
    return { ...value, ai_source: 'FALLBACK' };
  }

  /**
   * One Gemini call for several SOS. Each SOS is judged independently and matched back by id, so
   * one malformed item fails only that job instead of the whole batch.
   */
  private async extractBatch(jobs: AdvisoryJob[], texts: string[]): Promise<Array<Record<string, unknown> | Error>> {
    // The small fallback model takes one SOS: if the batch call fails, it answers the first job and the others keep
    // the Gemini error (requeued or cooled down as before).
    let geminiError: Error | undefined;
    const gemini = async () => {
      try {
        const { value, model } = await this.withGeminiModels(jobs[0]!.model, (model) => this.extractBatchWith(model, texts));
        return model === jobs[0]!.model ? value
          : value.map((entry) => (entry instanceof Error ? entry : { ...entry, ai_source: 'GEMINI_BACKUP' }));
      } catch (error) {
        throw (geminiError = error instanceof Error ? error : providerFailure(error));
      }
    };
    const fallback = this.fallbackCall(texts[0]!);
    const { value, source } = await hedgeWithFallback<Array<Record<string, unknown> | Error>>(
      gemini, fallback ? (signal) => fallback(signal).then((first) => [first]) : null, this.fallback?.hedgeMs ?? 0);
    if (source === 'PRIMARY' || !geminiError) return value;
    return [value[0]!, ...jobs.slice(1).map(() => geminiError!)];
  }

  private async extractBatchWith(model: string, texts: string[]): Promise<Array<Record<string, unknown> | Error>> {
    try {
      const items = texts.map((text, index) => ({ id: `S${index + 1}`, data: JSON.parse(text) as unknown }));
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [{ role: 'user', parts: [{ text: `Dưới đây là ${items.length} SOS độc lập, mỗi SOS có id. Đánh giá riêng từng SOS, không để SOS này ảnh hưởng SOS khác; trả đúng một phần tử trong "results" cho mỗi id và giữ nguyên id.\n\nDữ kiện:\n${JSON.stringify(items)}` }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: batchResponseSchema, temperature: 0, maxOutputTokens: Math.min(8192, 1536 * items.length) },
      });
      const parsed = await this.generate(model, body, 25_000) as { results?: unknown };
      const results = Array.isArray(parsed?.results) ? parsed.results as Array<Record<string, unknown>> : [];
      return items.map(({ id }, index) => {
        const found = results.find((entry) => entry && entry.id === id);
        if (!found) return new Error('AI_INVALID_OUTPUT');
        const { id: _id, ...rest } = found;
        const value = normalizeExtraction(rest, texts[index]!);
        return value ?? new Error('AI_INVALID_OUTPUT');
      });
    } catch (error) {
      throw providerFailure(error);
    }
  }

  /** Tries each configured key in order; returns the parsed JSON of the first successful response. */
  private async generate(model: string, body: string, perAttemptMs: number): Promise<unknown> {
    const apiKeys = getGeminiApiKeys();
    if (!apiKeys.length) throw new Error('AI_PROVIDER_ERROR:401');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const deadline = Date.now() + 35_000;
    let lastFailure: string | undefined;
    for (const [keyIndex, apiKey] of apiKeys.entries()) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        lastFailure = 'NETWORK';
        break;
      }
      let response: Response;
      const startedAt = Date.now();
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body,
          signal: AbortSignal.timeout(Math.min(perAttemptMs, remainingMs)),
        });
      } catch (error) {
        lastFailure = 'NETWORK';
        recordGeminiAttempt(model, keyIndex, error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? 'timeout' : 'network', (Date.now() - startedAt) / 1000);
        continue;
      }
      if (!response.ok) {
        const status = response.status;
        recordGeminiAttempt(model, keyIndex, geminiOutcomeForStatus(status), (Date.now() - startedAt) / 1000);
        if (status === 401 || status === 403 || status === 408 || status === 429 || status >= 500) {
          lastFailure = String(status);
          continue;
        }
        throw new Error(`AI_PROVIDER_ERROR:${status}`);
      }
      recordGeminiAttempt(model, keyIndex, 'ok', (Date.now() - startedAt) / 1000);
      const responseBody = await response.json() as {
        candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      } | null;
      const candidate = responseBody?.candidates?.[0];
      const parts = candidate?.content?.parts;
      const content = Array.isArray(parts)
        ? parts.filter((part) => !part?.thought && typeof part?.text === 'string').map((part) => part.text).join('')
        : '';
      try {
        return JSON.parse(content ?? '') as unknown;
      } catch {
        throw new GeminiInvalidJson(candidate?.finishReason === 'MAX_TOKENS' ? 'GEMINI_MAX_TOKENS' : content ? 'OUTPUT_JSON' : 'GEMINI_NO_TEXT');
      }
    }
    if (!lastFailure) throw new Error('AI_PROVIDER_ERROR:503');
    const status = Number(lastFailure);
    const retryable = lastFailure === 'NETWORK' || status === 408 || status >= 500;
    throw new Error(`${retryable ? 'AI_PROVIDER_RETRYABLE' : 'AI_PROVIDER_ERROR'}:${lastFailure}`);
  }
}
