import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import { AiConsoleSettings, type AiSettings } from '../src/ai/ai-console-settings';

describe('AI console settings', () => {
  it('re-reads the persisted settings after the short cache expires', async () => {
    let now = 0;
    let rows: unknown[] = [];
    const dataSource = { query: async () => rows } as unknown as DataSource;
    const store = new AiConsoleSettings(dataSource, {
      OLLAMA_MODEL: 'qwen-default:latest',
      AI_MODEL_ALLOWLIST: 'qwen-test:latest',
    }, () => now);
    expect(await store.current()).toEqual({ provider: 'gemini', model: 'qwen-default:latest', shadow_enabled: false });
    rows = [{ provider: 'ollama', model: 'qwen-test:latest', shadow_enabled: true }];
    expect((await store.current()).provider).toBe('gemini');
    now = 3_001;
    expect(await store.current()).toEqual(rows[0]);
  });

  it('locks the settings update and records its previous value, new value and Grafana login together', async () => {
    const original: AiSettings = { provider: 'ollama', model: 'qwen-default:latest', shadow_enabled: false };
    let persisted = original;
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      if (sql.startsWith('SELECT provider')) return [persisted];
      if (sql.includes('INSERT INTO ai_console_settings')) {
        persisted = { provider: 'ollama', model: String(params?.[1]), shadow_enabled: true };
      }
      return [];
    });
    const db = { query, transaction: (execute: (tx: { query: typeof query }) => unknown) => execute({ query }) };
    const store = new AiConsoleSettings(db as unknown as DataSource, {
      OLLAMA_MODEL: 'qwen-default:latest', AI_MODEL_ALLOWLIST: 'gemma:latest', OLLAMA_BASE_URL: 'http://ollama:11434',
    });
    const provider = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      models: [{ name: 'qwen-default:latest', size: 512 }, { name: 'gemma:latest', size: 512 }],
    }));
    try {
      expect(await store.current()).toEqual(original);
      const next = await store.update({ model: 'gemma:latest', shadow_enabled: true }, 'operator');
      expect(store.shadowModel(next)).toBe('qwen-default:latest');
      expect(await store.current()).toEqual(next);
      expect(query.mock.calls.slice(1, 5)).toEqual([
        ['SELECT pg_advisory_xact_lock(483002, 1)'],
        [expect.stringContaining('SELECT provider')],
        [expect.stringContaining('INSERT INTO ai_console_settings'), ['ollama', 'gemma:latest', true]],
        [expect.stringContaining('INSERT INTO ai_console_audit'), [JSON.stringify(original), JSON.stringify(next), 'operator']],
      ]);
    } finally {
      provider.mockRestore();
    }
  });

  it('rejects a model larger than the demo limit before persisting a setting', async () => {
    const transaction = jest.fn();
    const db = { query: async () => [], transaction } as unknown as DataSource;
    const store = new AiConsoleSettings(db, { OLLAMA_BASE_URL: 'http://ollama:11434', AI_MODEL_ALLOWLIST: 'large:latest' });
    const provider = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      models: [{ name: 'large:latest', size: 1024 ** 3 + 1 }],
    }));
    try {
      await expect(store.update({ model: 'large:latest' }, 'operator')).rejects.toMatchObject({
        code: 'AI_MODEL_TOO_LARGE', userMessage: expect.stringContaining('vượt giới hạn'),
      });
      expect(transaction).not.toHaveBeenCalled();
    } finally {
      provider.mockRestore();
    }
  });
});
