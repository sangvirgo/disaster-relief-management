import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import { AiAdvisoryService } from '../src/ai/ai-advisory.service';
import { AiConsoleSettings } from '../src/ai/ai-console-settings';
import { aiInputHash } from '../src/ai/ai-risk';

const requestId = '00000000-0000-4000-8000-000000000001';
const extraction = {
  summary: 'Người báo cho biết gia đình đang ở chỗ khô ráo.',
  weather_impact: 'Chưa có dữ liệu thời tiết phù hợp.',
  suggested_priority: 'P3',
  priority_score: 30,
  indicators: ['Ngập lụt'],
  priority_reasons: ['Gia đình cần được sơ tán'],
  facts: { people_affected: 3 },
  confidence: 0.8,
};

describe('AI model comparison', () => {
  it('sends the same instructions and input to both models and saves failures separately from the advisory', async () => {
    let finish!: (data: unknown[]) => void;
    const persisted = new Promise<unknown[]>((resolve) => { finish = resolve; });
    const query = jest.fn(async (sql: string, parameters?: unknown[]) => {
      if (sql.includes('FROM assistance_request r JOIN request_subject')) return [{
        version: 1, workCycle: 1, incidentCategoryCode: 'FLOOD', description: 'Gia đình cần được sơ tán.',
        peopleAffected: 3, childrenCount: null, elderlyCount: null, latitude: null, longitude: null,
      }];
      if (sql.includes('SELECT 1 FROM assistance_request')) return [1];
      if (sql.startsWith('INSERT INTO ai_advisory_comparison')) finish(parameters!);
      return [];
    });
    const db = { query, manager: { query } } as unknown as DataSource;
    const settings = new AiConsoleSettings(db, { OLLAMA_BASE_URL: 'http://ollama:11434', OLLAMA_MODEL: 'first:latest', AI_MODEL_ALLOWLIST: 'second:latest' });
    const worker = new AiAdvisoryService(db, undefined, settings);
    const prompts: Array<{ messages: Array<{ content: string }>; options: { temperature: number } }> = [];
    const provider = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return Response.json({
        models: [{ name: 'first:latest', size: 500 }, { name: 'second:latest', size: 500 }],
      });
      const body = JSON.parse(String(init?.body));
      prompts.push(body);
      return Response.json({ message: { content: JSON.stringify(body.model === 'first:latest' ? extraction : { ...extraction, facts: { people_affected: 9 } }) } });
    });
    try {
      await worker.startComparison(requestId, [
        { provider: 'ollama', model: 'first:latest' }, { provider: 'ollama', model: 'second:latest' },
      ], 'admin');
      const values = await persisted;
      expect(prompts).toHaveLength(2);
      expect(prompts[0]?.options.temperature).toBe(0);
      expect(prompts[1]?.messages).toEqual(prompts[0]?.messages);
      expect(values[2]).toBe(aiInputHash(prompts[0]!.messages[1]!.content.split('\n')[1]!));
      expect(JSON.parse(String(values[6]))).toEqual([
        expect.objectContaining({ status: 'COMPLETED', valid_extraction: true, counts_match_input: true, has_vietnamese: true }),
        expect.objectContaining({ status: 'FAILED', error_code: 'AI_INVALID_OUTPUT', valid_extraction: true, counts_match_input: false, has_vietnamese: true }),
      ]);
      expect(query.mock.calls).not.toEqual(expect.arrayContaining([[expect.stringMatching(/UPDATE ai_advisory/u), expect.anything()]]));
    } finally {
      provider.mockRestore();
    }
  });
});
