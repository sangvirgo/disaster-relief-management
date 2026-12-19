import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import { AiAdvisoryService } from '../src/ai/ai-advisory.service';
import { AiConsoleSettings } from '../src/ai/ai-console-settings';

const requestId = '00000000-0000-4000-8000-000000000001';
const extraction = {
  summary: 'Người báo cho biết gia đình đang ở chỗ khô ráo.',
  weather_impact: 'Chưa có dữ liệu thời tiết phù hợp.',
  suggested_priority: 'P3',
  priority_score: 25,
  rubric: { context: 'PERSON', person_evidence: 'Gia đình cần được sơ tán', severity: '50', exposure: '0', coping_loss: '50', trend: 'UNKNOWN', forecast: 'UNKNOWN' },
  indicators: ['Đang đi'],
  priority_reasons: ['Gia đình cần được sơ tán'],
  facts: { people_affected: 3 },
  confidence: 0.8,
};

function comparisonFixture(recent: string[] = [], onPersist?: (data: unknown[]) => void) {
  let finish!: (data: unknown[]) => void;
  const persisted = new Promise<unknown[]>((resolve) => { finish = resolve; });
  const query = jest.fn(async (sql: string, parameters?: unknown[]) => {
    if (sql.includes('FROM assistance_request r JOIN request_subject')) return [{
      version: 1, workCycle: 1, incidentCategoryCode: 'FLOOD', description: 'Gia đình cần được sơ tán.',
      peopleAffected: 3, childrenCount: null, elderlyCount: null, latitude: null, longitude: null,
    }];
    if (sql.includes('SELECT 1 FROM assistance_request')) return [1];
    if (sql.includes('INSERT INTO ai_daily_usage')) return [{ calls: 1 }];
    if (sql.startsWith('SELECT id FROM assistance_request ORDER BY')) return recent.map((id) => ({ id }));
    if (sql.startsWith('INSERT INTO ai_advisory_comparison')) {
      onPersist?.(parameters!);
      finish(parameters!);
    }
    return [];
  });
  const db = { query, manager: { query } } as unknown as DataSource;
  const settings = new AiConsoleSettings(db, { OLLAMA_BASE_URL: 'http://ollama:11434', OLLAMA_MODEL: 'first:latest', AI_MODEL_ALLOWLIST: 'second:latest' });
  return { worker: new AiAdvisoryService(db, undefined, settings), query, persisted };
}

describe('AI model comparison', () => {
  it('queues only SOS without a measured pair for the current prompt and can stop the queue', async () => {
    const { worker, query, persisted } = comparisonFixture();
    const provider = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => String(input).endsWith('/api/tags')
      ? Response.json({ models: [{ name: 'first:latest', size: 500 }, { name: 'second:latest', size: 500 }] })
      : Response.json({ message: { content: JSON.stringify(extraction) } }));
    const base = query.getMockImplementation()!;
    query.mockImplementation(async (sql: string, parameters?: unknown[]) => (sql.startsWith('SELECT r.id FROM assistance_request r')
      ? [{ id: requestId }, { id: requestId }] : base(sql, parameters)));
    try {
      const models = [{ provider: 'ollama', model: 'first:latest' }, { provider: 'ollama', model: 'second:latest' }];
      await expect(worker.startPendingComparisons(0, models, 'admin')).resolves.toMatchObject({ count: 2 });
      expect(worker.cancelComparisons()).toBe(2);
      await new Promise((resolve) => setImmediate(resolve));
      await persisted;
      expect(query.mock.calls.filter(([sql]) => String(sql).startsWith('INSERT INTO ai_advisory_comparison'))).toHaveLength(1);
      expect(worker.cancelComparisons()).toBe(0);
    } finally {
      provider.mockRestore();
    }
  });

  it('sends the same instructions and input to both models and saves failures separately from the advisory', async () => {
    const { worker, query, persisted } = comparisonFixture();
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    const prompts: Array<{ messages: Array<{ content: string }>; options: { temperature: number } }> = [];
    const provider = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return Response.json({
        models: [{ name: 'first:latest', size: 500 }, { name: 'second:latest', size: 500 }],
      });
      const body = JSON.parse(String(init?.body));
      prompts.push(body);
      if (!body.messages) return Response.json({ done: true });
      if (body.options.num_predict === 1) return Response.json({ message: { content: '{' } });
      const value = body.model === 'first:latest' ? extraction : {
        ...extraction, summary: 'Reported people are safe. Contact example@example.com',
        indicators: [' flood ', 'needs-rescue', 'UNKNOWN_CODE', 'Cần cứu hộ '.repeat(12).trim()], provider_note: 'omit',
        facts: { people_affected: 3, unrelated: { description: 'omit' } },
      };
      return Response.json({
        message: { content: JSON.stringify(value) },
        load_duration: 1_000_000, prompt_eval_duration: 23_000_000, eval_duration: 34_000_000,
      });
    });
    try {
      await worker.startComparison(requestId, [
        { provider: 'ollama', model: 'first:latest' }, { provider: 'ollama', model: 'second:latest' },
      ], 'admin');
      const values = await persisted;
      expect(timeout.mock.calls.filter(([milliseconds]) => milliseconds === 240_000)).toHaveLength(6);
      expect(prompts).toHaveLength(6);
      for (const index of [0, 3]) {
        expect(prompts[index]).not.toHaveProperty('messages');
        expect(prompts[index + 1]).toMatchObject({ options: { num_predict: 1, temperature: 0 } });
        expect(prompts[index + 2]).toMatchObject({ options: { num_predict: 640, temperature: 0 } });
        expect(prompts[index + 1]?.messages).toEqual(prompts[index + 2]?.messages);
      }
      expect(prompts[2]?.messages).toEqual(prompts[5]?.messages);
      // The stored hash identifies the full snapshot both providers start from; Ollama receives it with nulls removed.
      expect(values[2]).toMatch(/^[0-9a-f]{64}$/u);
      expect(prompts[2]!.messages[1]!.content).not.toContain(':null,"');
      expect(String(values[6])).not.toContain('example@example.com');
      expect(JSON.parse(String(values[7]))).toEqual({ people_affected: 3, children_count: null, elderly_count: null });
      expect(JSON.parse(String(values[6]))).toEqual([
        expect.objectContaining({
          status: 'COMPLETED', valid_extraction: true, counts_match_input: true, has_vietnamese: true,
          failure_reasons: [], load_duration_ms: 1, prompt_eval_duration_ms: 23, eval_duration_ms: 34,
        }),
        expect.objectContaining({
          status: 'FAILED', error_code: 'AI_INVALID_OUTPUT', valid_extraction: false, counts_match_input: true,
          has_vietnamese: false, failure_reasons: ['SUMMARY_VIETNAMESE', 'INDICATORS_VIETNAMESE', 'INDICATORS_LENGTH'],
          extracted_json: { ...extraction, summary: 'Reported people are safe. Contact [đã ẩn email]',
            indicators: ['Ngập lụt', 'Cần cứu hộ', 'UNKNOWN_CODE', 'Cần cứu hộ '.repeat(12).trim()] },
        }),
      ]);
      expect(query.mock.calls).not.toEqual(expect.arrayContaining([[expect.stringMatching(/UPDATE ai_advisory/u), expect.anything()]]));
    } finally {
      provider.mockRestore();
      timeout.mockRestore();
    }
  });

  it.each([
    ['timeout during preload', 'AI_OLLAMA_TIMEOUT', ['OLLAMA_PRELOAD'], null],
    ['HTTP error during warm-up', 'AI_OLLAMA_HTTP', ['OLLAMA_WARMUP'], 500],
    ['network error during measurement', 'AI_OLLAMA_NETWORK', [], null],
  ] as const)('reports an Ollama %s with stable diagnostics', async (scenario, error_code, failure_reasons, provider_http_status) => {
    const { worker, persisted } = comparisonFixture();
    const provider = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return Response.json({
        models: [{ name: 'first:latest', size: 500 }, { name: 'second:latest', size: 500 }],
      });
      const { model, messages, options } = JSON.parse(String(init?.body));
      if (model === 'first:latest') {
        if (!messages && scenario === 'timeout during preload') throw new DOMException('private context', 'TimeoutError');
        if (options.num_predict === 1 && scenario === 'HTTP error during warm-up') return new Response('private context', { status: 500 });
        if (options.num_predict === 640 && scenario === 'network error during measurement') throw new TypeError('private context');
      }
      return Response.json({ message: { content: JSON.stringify(extraction) } });
    });
    try {
      await worker.startComparison(requestId, [
        { provider: 'ollama', model: 'first:latest' }, { provider: 'ollama', model: 'second:latest' },
      ], 'admin');
      const rows = String((await persisted)[6]);
      expect(rows).not.toContain('private context');
      expect(JSON.parse(rows)).toEqual([
        expect.objectContaining({ status: 'FAILED', error_code, failure_reasons, provider_http_status, extracted_json: null }),
        expect.objectContaining({ status: 'COMPLETED' }),
      ]);
    } finally {
      provider.mockRestore();
    }
  });

  it('retries a transient Ollama HTTP 500 once within the phase budget', async () => {
    const { worker, persisted } = comparisonFixture();
    let attempts = 0;
    const provider = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return Response.json({
        models: [{ name: 'first:latest', size: 500 }, { name: 'second:latest', size: 500 }],
      });
      const { model, options } = JSON.parse(String(init?.body));
      if (model === 'first:latest' && options.num_predict === 640 && ++attempts === 1) {
        return new Response('Ollama runner failure', { status: 500 });
      }
      return Response.json({ message: { content: JSON.stringify(extraction) } });
    });
    try {
      await worker.startComparison(requestId, [
        { provider: 'ollama', model: 'first:latest' }, { provider: 'ollama', model: 'second:latest' },
      ], 'admin');
      const rows = JSON.parse(String((await persisted)[6]));
      expect(attempts).toBe(2);
      expect(rows[0]).toMatchObject({ status: 'COMPLETED', error_code: null });
    } finally {
      provider.mockRestore();
    }
  });

  it('runs a recent batch serially and holds the comparison slot during the rest between SOS', async () => {
    const secondId = '00000000-0000-4000-8000-000000000002';
    const written: Array<{ id: unknown; timestamp: number }> = [];
    let finish!: () => void;
    const completed = new Promise<void>((resolve) => { finish = resolve; });
    const { worker, query, persisted } = comparisonFixture([requestId, secondId], (parameters) => {
      written.push({ id: parameters[1], timestamp: performance.now() });
      if (written.length === 2) finish();
    });
    const models = [
      { provider: 'ollama', model: 'first:latest' }, { provider: 'ollama', model: 'second:latest' },
    ];
    const provider = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/api/tags')) return Response.json({
        models: [{ name: 'first:latest', size: 500 }, { name: 'second:latest', size: 500 }],
      });
      return Response.json({ message: { content: JSON.stringify(extraction) } });
    });
    try {
      const batch = await worker.startRecentComparisons(5, 1, models, 'admin');
      expect(batch.count).toBe(2);
      expect(query).toHaveBeenCalledWith(expect.stringContaining('ORDER BY received_at DESC, id DESC LIMIT $1'), [5]);
      expect((await persisted)[0]).toBe(batch.run_id);
      expect(written.map(({ id }) => id)).toEqual([requestId]);
      await expect(worker.startComparison(requestId, models, 'admin')).rejects.toMatchObject({ code: 'AI_COMPARISON_BUSY' });
      await completed;
      expect(written.map(({ id }) => id)).toEqual([requestId, secondId]);
      expect(written[1]!.timestamp - written[0]!.timestamp).toBeGreaterThanOrEqual(980);
    } finally {
      provider.mockRestore();
    }
  });

  it('accepts configured Gemini pairs, ignores thought parts, and marks token-truncated JSON', async () => {
    const { worker, persisted } = comparisonFixture();
    const previous = process.env;
    process.env = { ...previous, GEMINI_MODEL: 'gemini-main', GEMINI_BACKUP_MODEL: 'gemini-backup', GEMINI_API_KEYS: '["test-key"]',
      GEMINI_DAILY_CALL_LIMIT: '0' };
    const provider = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      expect(JSON.parse(String(init?.body)).generationConfig.maxOutputTokens).toBe(2048);
      if (String(input).includes('gemini-main:')) {
        return Response.json({ candidates: [{ content: { parts: [{ thought: true, text: 'private thought' }, { text: JSON.stringify(extraction) }] } }] });
      }
      return Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"summary":' }] } }] });
    });
    try {
      expect(worker.geminiComparisonModels()).toEqual(['gemini-main', 'gemini-backup']);
      await expect(worker.startComparison(requestId, [
        { provider: 'gemini', model: 'gemini-main' }, { provider: 'gemini', model: 'unconfigured' },
      ], 'admin')).rejects.toMatchObject({ code: 'AI_COMPARISON_MODELS_INVALID', userMessage: 'Mô hình so sánh không hợp lệ.' });
      expect(provider).not.toHaveBeenCalled();
      await worker.startComparison(requestId, [
        { provider: 'gemini', model: 'gemini-main' }, { provider: 'gemini', model: 'gemini-backup' },
      ], 'admin');
      const rows = String((await persisted)[6]);
      expect(rows).not.toContain('private thought');
      expect(JSON.parse(rows)).toEqual([
        expect.objectContaining({ status: 'COMPLETED', valid_extraction: true, failure_reasons: [] }),
        expect.objectContaining({ status: 'FAILED', error_code: 'AI_INVALID_OUTPUT', failure_reasons: ['GEMINI_MAX_TOKENS'], extracted_json: null }),
      ]);
    } finally {
      provider.mockRestore();
      process.env = previous;
    }
  });
});
