import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '@c48/technical';
import { getOllamaFallbackConfig } from '@c48/technical/ai/ollama-json-client';
import type { DataSource } from 'typeorm';
import { hasGeminiApiKeys } from './gemini-api-keys';

export type AiProvider = 'gemini' | 'ollama';
export type AiSettings = { provider: AiProvider; model: string | null; shadow_enabled: boolean };

const MODEL_NAME = /^[a-z0-9][a-z0-9._-]{0,39}(?::[a-z0-9][a-z0-9._-]{0,18})?$/u;
const SELECT_SETTINGS = 'SELECT provider, model, shadow_enabled FROM ai_console_settings WHERE singleton';

export function consoleError(code: string, status: number, userMessage: string): AppError {
  return new AppError(code, { status, userMessage });
}

export function checkConsoleToken(expected: string | undefined, supplied: string | undefined): void {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  if (!expected || !supplied || !timingSafeEqual(digest(expected), digest(supplied))) {
    throw consoleError('AI_CONSOLE_UNAUTHORIZED', 401, 'Thông tin xác thực bảng điều khiển AI không hợp lệ.');
  }
}

export class AiConsoleSettings {
  private cache?: { value: AiSettings; expires: number };
  private revision = 0;
  readonly defaults: AiSettings;
  readonly models: readonly string[];

  constructor(
    private readonly db: DataSource,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly now = Date.now,
  ) {
    const model = env.OLLAMA_MODEL?.trim() || null;
    this.defaults = { provider: env.AI_PROVIDER?.trim().toLowerCase() === 'ollama' ? 'ollama' : 'gemini', model, shadow_enabled: false };
    this.models = [...new Set([model, ...(env.AI_MODEL_ALLOWLIST ?? '').split(',').map((value) => value.trim())])]
      .filter((value): value is string => value !== null && MODEL_NAME.test(value)).slice(0, 8);
  }

  async current(): Promise<AiSettings> {
    if (this.cache && this.cache.expires > this.now()) return this.cache.value;
    const revision = this.revision;
    const rows = await this.db.query(SELECT_SETTINGS) as AiSettings[];
    if (revision !== this.revision) return this.current();
    const value = this.resolve(rows[0]);
    this.cache = { value, expires: this.now() + 3_000 };
    return value;
  }

  private resolve(row: AiSettings | undefined): AiSettings {
    if (!row) return this.defaults;
    return { ...row, model: row.model !== null && this.models.includes(row.model) ? row.model : this.defaults.model };
  }

  ollama(model: string | null) {
    return getOllamaFallbackConfig({ ...this.env, OLLAMA_MODEL: model ?? '' });
  }

  requireModel(model: unknown): string {
    if (typeof model !== 'string' || !this.models.includes(model)) {
      throw consoleError('AI_MODEL_NOT_ALLOWED', 400, 'Mô hình Ollama không có trong danh sách cho phép.');
    }
    return model;
  }

  shadowModel(settings: AiSettings): string | null {
    return settings.provider === 'gemini'
      ? settings.model
      : this.models.find((model) => model !== settings.model) ?? null;
  }

  async requireInstalledOllamaModels(models: readonly string[]): Promise<void> {
    if (!models.length) return;
    const config = this.ollama(models[0]!);
    if (!config) throw consoleError('AI_OLLAMA_UNAVAILABLE', 409, 'Chưa cấu hình kết nối hoặc mô hình Ollama.');
    let installed: Array<{ name: string; size: number }>;
    try {
      const response = await fetch(`${config.baseUrl}/api/tags`, { signal: AbortSignal.timeout(3_000) });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('OLLAMA_TAGS_FAILED');
      }
      const payload = await response.json() as { models: Array<{ name: string; size: number }> };
      if (!Array.isArray(payload.models)) throw new Error('OLLAMA_TAGS_INVALID');
      installed = payload.models;
    } catch {
      throw consoleError('AI_OLLAMA_UNAVAILABLE', 409, 'Chưa thể kết nối với Ollama.');
    }
    for (const model of models) {
      const name = model.includes(':') ? model : `${model}:latest`;
      const info = installed.find((tag) => tag.name === name);
      if (!info) throw consoleError('AI_MODEL_NOT_INSTALLED', 409, 'Mô hình Ollama chưa được tải về máy chủ.');
      if (!Number.isSafeInteger(info.size) || info.size <= 0 || info.size > 1024 ** 3) {
        throw consoleError('AI_MODEL_TOO_LARGE', 409, 'Mô hình Ollama vượt giới hạn dung lượng 1 GiB.');
      }
    }
  }

  async update(patch: Partial<AiSettings>, actor: string): Promise<AiSettings> {
    if (patch.model || patch.provider === 'ollama' || patch.shadow_enabled === true) {
      const candidate = { ...await this.current(), ...patch };
      const models = [candidate.model, candidate.shadow_enabled ? this.shadowModel(candidate) : null];
      await this.requireInstalledOllamaModels([...new Set(models.filter((model): model is string => model !== null))]);
    }
    const value = await this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(483002, 1)');
      const rows = await manager.query(SELECT_SETTINGS) as AiSettings[];
      const previous = this.resolve(rows[0]);
      const next = { ...previous, ...patch };
      if ((patch.provider === 'ollama' || patch.model !== undefined || patch.shadow_enabled === true) && !this.ollama(next.model)) {
        throw consoleError('AI_OLLAMA_UNAVAILABLE', 409, 'Chưa cấu hình kết nối hoặc mô hình Ollama.');
      }
      if (next.shadow_enabled && !this.shadowModel(next)) {
        throw consoleError('AI_SHADOW_MODEL_UNAVAILABLE', 409, 'Cần thêm một mô hình Ollama để chạy so sánh bóng.');
      }
      if (next.provider === 'gemini' && (patch.provider === 'gemini' || patch.shadow_enabled === true) && !hasGeminiApiKeys(this.env)) {
        throw consoleError('AI_GEMINI_UNAVAILABLE', 409, 'Chưa cấu hình khóa truy cập Gemini hợp lệ.');
      }
      await manager.query(
        `INSERT INTO ai_console_settings (singleton, provider, model, shadow_enabled) VALUES (true, $1, $2, $3)
         ON CONFLICT (singleton) DO UPDATE SET provider=excluded.provider, model=excluded.model, shadow_enabled=excluded.shadow_enabled`,
        [next.provider, next.model, next.shadow_enabled],
      );
      await manager.query('INSERT INTO ai_console_audit (previous_value, new_value, actor) VALUES ($1, $2, $3)',
        [JSON.stringify(rows[0] ?? previous), JSON.stringify(next), actor]);
      return next;
    });
    this.revision++;
    delete this.cache;
    return value;
  }
}
