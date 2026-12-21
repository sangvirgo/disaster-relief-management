import { readReplenishmentParameters } from './replenishment-input';
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { getGeminiApiKeys } from '@c48/technical/ai/gemini-api-keys';
import { callGeminiJson } from '@c48/technical/ai/gemini-json-client';
import { callOllamaJson, getOllamaFallbackConfig, hedgeWithFallback } from '@c48/technical/ai/ollama-json-client';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { needExtractionCallLimit } from '../need-extraction/need-extraction-sweep.service';
import { takeDailyGeminiCall } from '../need-extraction/need-extraction.repository';
import { daysOfStock, floodSeason, HAZARD_AREAS, HISTORY_DAYS, nearestArea } from './hazard-areas';
import {
  Advice, AdviceInput, AdviceSource, ADVICE_MAX_GAPS, adviceSchema, geminiAdvicePrompt, ollamaAdvicePrompt, parseAdvice, ruleAdvice,
} from './supply-gap-advice.logic';
import { requireSupplyGapPermission, SUPPLY_GAP_VIEW_SQL, SupplyGapViewRow, supplyGapView, supplyGapViewParams } from './supply-gaps.helpers';

/** Both stay under the proxy's 60 s read timeout. */
const GEMINI_DEADLINE_MS = 20_000;
const OLLAMA_TIMEOUT_MS = 45_000;
const HEDGE_MS = 8_000;
const WEATHER_TIMEOUT_MS = 4_000;

interface Forecast { rain_24h_mm: number; max_gust_kmh: number; alerts: string[] }

/**
 * On-demand advice over the open supply gaps: Gemini first, the local model as backup, stock rules when both fail.
 * It reads only; no drive, transfer or stock movement is created, and the model never supplies a quantity.
 */
@Injectable()
export class SupplyGapAdviceService {
  private readonly logger = new Logger(SupplyGapAdviceService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sessions: LogisticsSessionService,
  ) {}

  async advise(request: Request): Promise<Record<string, unknown>> {
    const session = await this.sessions.require(request);
    requireSupplyGapPermission(session, 'SUPPLY_GAP_VIEW');
    const rows = await this.dataSource.query(
      `${SUPPLY_GAP_VIEW_SQL} WHERE g.status='OPEN' ORDER BY (g.severity='RED') DESC, g.gap_qty DESC, g.id LIMIT $3`,
      [...supplyGapViewParams(), ADVICE_MAX_GAPS],
    ) as SupplyGapViewRow[];
    const generated_at = new Date().toISOString();
    if (!rows.length) return { source: 'RULES', items: [], prepare_items: [], areas: await this.areas(), generated_at };

    const areas = await this.areas();
    const { input, backups, itemIds, evidence } = await this.facts(rows, areas.filter((area) => area.forecast?.alerts.length).map((area) => area.name));
    const { advice, source } = await this.ask(input);
    const byRef = new Map(input.gaps.map((fact, index) => [fact.ref, { fact, row: supplyGapView(rows[index]!) }]));
    return {
      source,
      items: advice.rows.map(({ ref, action, reason }) => {
        const { fact, row } = byRef.get(ref)!;
        return {
          gap_id: row.id, item_name: row.item_name, warehouse_name: row.warehouse_name, severity: row.severity,
          gap_qty: row.gap_qty, unit_name: fact.unit, days_of_stock: fact.days_of_stock, action, reason,
          demand: row.demand, free_stock: fact.free_stock, pledged: row.pledged, campaign_ids: row.campaign_ids,
          evidence: evidence.get(row.id as string) ?? null,
          backups: backups.filter((backup) => backup.gap_id === row.id)
            .map(({ warehouse_id, name, available }) => ({ warehouse_id, name, available })),
        };
      }),
      prepare_items: advice.prepare.map((name) => ({ item_id: itemIds.get(name)!, name })),
      areas,
      generated_at,
    };
  }

  private async facts(rows: SupplyGapViewRow[], weatherWarnings: string[]): Promise<{
    input: AdviceInput;
    backups: Array<{ gap_id: string; warehouse_id: string; name: string; available: string }>;
    itemIds: Map<string, string>;
    evidence: Map<string, Record<string, unknown>>;
  }> {
    const [stock, catalog, units, backups, policy] = await Promise.all([
      this.dataSource.query(
        `SELECT g.id, ST_Y(w.location::geometry) AS latitude, ST_X(w.location::geometry) AS longitude,
                COALESCE((SELECT b.on_hand - b.reserved FROM stock_balance b WHERE b.warehouse_id=g.warehouse_id AND b.item_id=g.item_id),0)::text AS available,
                GREATEST(0,COALESCE((SELECT -SUM(m.delta_on_hand) FROM stock_movement m JOIN stock_balance b ON b.id=m.balance_id
                   WHERE b.warehouse_id=g.warehouse_id AND b.item_id=g.item_id AND m.movement_type IN ('ISSUE','RETURN')
                     AND m.created_at >= now() - make_interval(days => $2::int)),0))::text AS issued
           FROM supply_gap g JOIN warehouse w ON w.id=g.warehouse_id WHERE g.id=ANY($1::uuid[])`,
        [rows.map((row) => row.id), HISTORY_DAYS],
      ) as Promise<Array<{ id: string; latitude: number | null; longitude: number | null; available: string; issued: string }>>,
      this.dataSource.query("SELECT id, name FROM item WHERE status='ACTIVE' ORDER BY name LIMIT 60") as Promise<Array<{ id: string; name: string }>>,
      this.dataSource.query('SELECT code, display_name FROM unit') as Promise<Array<{ code: string; display_name: string }>>,
      this.dataSource.query(
        `SELECT g.id AS gap_id, w.id AS warehouse_id, w.name, COALESCE(
                  (SELECT candidate->>'spare' FROM jsonb_array_elements(g.plan->'candidates') AS candidate
                    WHERE candidate->>'id'=w.id::text),
                  (b.on_hand - b.reserved)::text) AS available
           FROM supply_gap g JOIN warehouse w ON w.id=ANY(g.backup_warehouse_ids)
           JOIN stock_balance b ON b.warehouse_id=w.id AND b.item_id=g.item_id
          WHERE g.id=ANY($1::uuid[]) ORDER BY w.name`,
        [rows.map((row) => row.id)],
      ) as Promise<Array<{ gap_id: string; warehouse_id: string; name: string; available: string }>>,
      readReplenishmentParameters(this.dataSource),
    ]);
    const date = today();
    const forecasts = new Map(await Promise.all(stock.map(async (entry) => [
      entry.id, entry.latitude == null || entry.longitude == null ? null : await this.forecast(Number(entry.latitude), Number(entry.longitude)),
    ] as const)));
    const evidence = new Map<string, Record<string, unknown>>();
    const input: AdviceInput = {
      weather_warnings: weatherWarnings,
      catalog: catalog.map((item) => item.name),
      gaps: rows.map((row, index) => {
        const view = supplyGapView(row) as Record<string, string>;
        const facts = stock.find((entry) => entry.id === row.id);
        const area = facts?.latitude == null || facts.longitude == null ? null : nearestArea(Number(facts.latitude), Number(facts.longitude));
        const season = area ? floodSeason(area.basin, date) : null;
        const forecast = forecasts.get(row.id) ?? null;
        if (area && season) evidence.set(row.id, { area: area.name, hazards: area.hazards, flood_season: season, forecast });
        return {
          ref: `g${index + 1}`,
          item: row.item_name,
          unit: units.find((unit) => unit.code === row.unit_code)?.display_name ?? row.unit_code,
          severity: row.severity as 'RED' | 'YELLOW',
          shortage: view.gap_qty!,
          free_stock: facts?.available ?? '0',
          pledged: view.pledged!,
          estimated_extra_need: view.forecast_demand!,
          backup_has_stock: row.backup_warehouse_ids.length > 0,
          issued_last_30_days: facts?.issued ?? '0',
          days_of_stock: daysOfStock(Number(facts?.available ?? 0), Number(facts?.issued ?? 0), season?.soon ?? false, Number(policy.season_factor)),
          region: area?.name ?? 'Chưa rõ',
          area_hazards: area?.hazards ?? [],
          flood_season_now_or_soon: season?.soon ?? false,
          forecast_24h: forecast,
        };
      }),
    };
    return { input, backups, evidence, itemIds: new Map(catalog.map((item) => [item.name, item.id])) };
  }

  /** The reference areas with their flood season and the current 24 h forecast. */
  private async areas() {
    const date = today();
    return Promise.all(HAZARD_AREAS.map(async (area) => ({
      name: area.name, hazards: area.hazards, flood_season: floodSeason(area.basin, date),
      forecast: await this.forecast(area.latitude, area.longitude),
    })));
  }

  private async ask(input: AdviceInput): Promise<{ advice: Advice; source: AdviceSource }> {
    const ollama = getOllamaFallbackConfig();
    const fallback = ollama ? async (signal: AbortSignal): Promise<Advice> => {
      const raw = await callOllamaJson({
        config: { ...ollama, timeoutMs: OLLAMA_TIMEOUT_MS }, prompt: ollamaAdvicePrompt(input),
        responseSchema: adviceSchema(input, false), maxOutputTokens: 512, signal,
      });
      const advice = parseAdvice(raw, input);
      if (!advice) throw new Error('SUPPLY_ADVICE_OLLAMA_INVALID');
      return advice;
    } : null;
    try {
      const result = await hedgeWithFallback(() => this.gemini(input), fallback, HEDGE_MS);
      return { advice: result.value, source: result.source === 'PRIMARY' ? 'GEMINI' : 'OLLAMA' };
    } catch {
      this.logger.warn('SUPPLY_ADVICE_AI_UNAVAILABLE');
      return { advice: ruleAdvice(input), source: 'RULES' };
    }
  }

  private async gemini(input: AdviceInput): Promise<Advice> {
    const apiKeys = getGeminiApiKeys();
    if (!apiKeys.length) throw new Error('SUPPLY_ADVICE_GEMINI_DISABLED');
    const primary = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
    const models = [...new Set([primary, process.env.GEMINI_BACKUP_MODEL?.trim() || primary])];
    const deadlineMs = Date.now() + GEMINI_DEADLINE_MS;
    let failure: unknown = new Error('SUPPLY_ADVICE_GEMINI_QUOTA');
    for (const model of models) {
      if (!(await takeDailyGeminiCall(this.dataSource, needExtractionCallLimit()))) break;
      try {
        const advice = parseAdvice(await callGeminiJson({
          model, apiKeys, prompt: geminiAdvicePrompt(input), responseSchema: adviceSchema(input, true),
          timeoutMs: 15_000, deadlineMs, maxOutputTokens: 2048,
        }), input);
        if (advice) return advice;
        failure = new Error('SUPPLY_ADVICE_GEMINI_INVALID');
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }

  /** Null when the response service or its provider cannot answer; advice still works without it. */
  private async forecast(latitude: number, longitude: number): Promise<Forecast | null> {
    const base = process.env.RESPONSE_BASE_URL ?? '';
    if (!base) return null;
    try {
      const response = await fetch(`${base.replace(/\/$/u, '')}/api/v1/response/weather/at?latitude=${latitude}&longitude=${longitude}`,
        { signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS) });
      if (!response.ok) return null;
      const body = await response.json() as { rain_24h_mm: number; max_gust_kmh: number; alerts: { message: string }[] };
      return { rain_24h_mm: body.rain_24h_mm, max_gust_kmh: body.max_gust_kmh, alerts: body.alerts.map((alert) => alert.message) };
    } catch {
      return null;
    }
  }
}

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}
