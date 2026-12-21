import { Logger } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import { AiAdvisoryService } from '../src/ai/ai-advisory.service';
import { assess, NO_WEATHER_IMPACT, validatedFacts } from '../src/ai/tiered-v2';
import { TRIAGE_RULES } from '../src/ai/triage-policy';

const DESCRIPTION = 'Nước tràn vào nhà rất nhanh, hai bé nhỏ cần được đưa ra ngoài; cả nhà cũng cần nước uống và mì gói.';
const GEMINI_FACTS = {
  facts: [
    { concept: 'RISING_WATER', quote: 'Nước tràn vào nhà rất nhanh' },
    { concept: 'EVACUATION', quote: 'hai bé nhỏ cần được đưa ra ngoài' },
  ],
};
const JOB_ID = '00000000-0000-4000-8000-000000000101';
const job = {
  id: JOB_ID, request_id: 'request-1', input_hash: 'hash', attempts: 1, claim_token: '00000000-0000-4000-8000-000000000199',
  model: 'gemini-3.5-flash-lite', request_version: 1, workCycle: 1, latest_id: JOB_ID, incidentCategoryCode: 'FLOOD',
  description: DESCRIPTION, reliefItemsText: null, peopleAffected: 3, childrenCount: 2, elderlyCount: null,
  reporterDeclaredDanger: false, needsRescue: true, needsReliefSupplies: false, latitude: null, longitude: null,
  requestStatus: 'VERIFIED', receivedAt: new Date(), recentFactUpdate: true,
};
const sosText = (weather: unknown = null) => JSON.stringify({
  sos: { incident_category_code: 'FLOOD', description: DESCRIPTION, people_affected: 3, children_count: 2, elderly_count: null,
    reporter_declared_danger: false, needs_rescue: true, needs_relief_supplies: false },
  weather,
});
const geminiReply = (value: unknown) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
const forecast = { source: 'test', fetched_at: '2026-12-22T00:00:00Z', stale: false, period: 'next_24_hours', rain_24h_mm: 42,
  peak_rain_1h_mm: 8, max_gust_kmh: 40, temperature_c: 26, alerts: [] };

describe('Gemini extraction for the SOS advisory', () => {
  beforeEach(() => { jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined); });
  afterEach(() => { jest.restoreAllMocks(); delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_BACKUP_MODEL; });

  it('stores the Gemini answer as Gemini (not fallback) and keeps the quotes', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(geminiReply(GEMINI_FACTS));
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    // A configured local fallback must stay idle while Gemini answers validly.
    worker['fallback'] = { baseUrl: 'http://ollama.test', model: 'qwen-test', timeoutMs: 5_000, hedgeMs: 60_000 } as never;
    const fallback = jest.spyOn(worker as never as { fallbackExtract(text: string): Promise<unknown> }, 'fallbackExtract');
    jest.spyOn(worker as never as { claimJob(): Promise<unknown> }, 'claimJob')
      .mockResolvedValueOnce(job).mockResolvedValue(undefined);

    await worker['processOne']();

    expect(fallback).not.toHaveBeenCalled();
    const completed = query.mock.calls.find(([sql]) => String(sql).includes("status='COMPLETED'"));
    expect(completed).toBeDefined();
    const stored = JSON.parse(String((completed![1] as unknown[])[1])) as Record<string, unknown>;
    expect(stored.ai_source).toBeUndefined();
    expect(stored.model_priority).toBe('P3');
    expect(stored.facts).toEqual([
      expect.objectContaining({ concept: 'RISING_WATER', quote: 'Nước tràn vào nhà rất nhanh' }),
      expect.objectContaining({ concept: 'EVACUATION', quote: 'hai bé nhỏ cần được đưa ra ngoài' }),
    ]);
    expect(stored.suggested_priority).toBe('P2');
  });

  it('drops one bad fact instead of rejecting the whole answer', async () => {
    const facts = validatedFacts({ facts: [
      { concept: 'RISING_WATER', quote: 'Nước tràn vào nhà rất nhanh' },
      { concept: 'MADE_UP_CONCEPT', quote: 'hai bé nhỏ' },
      { concept: 'EVACUATION', quote: 'hai bé nhỏ cần được đưa ra ngoài', attribute: 'NOT_AN_ENUM' },
    ] }, { description: DESCRIPTION });
    expect(facts).toEqual([expect.objectContaining({ concept: 'RISING_WATER' })]);
    expect(validatedFacts({ facts: [] }, { description: DESCRIPTION })).toEqual([]);
    expect(validatedFacts('not an object', { description: DESCRIPTION })).toBeNull();
  });

  it('keeps the summary and the 24-hour weather sentence, and rejects past-window weather', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(geminiReply({
      ...GEMINI_FACTS,
      summary: 'Người báo cho biết nước tràn vào nhà nhanh và hai bé nhỏ cần được đưa ra ngoài.',
      weather_impact: 'Trong 24 giờ qua trời mưa to.',
    }));
    const worker = new AiAdvisoryService({} as DataSource);
    const out = await worker['extract'](job as never, sosText(forecast));
    expect(out).toMatchObject({ summary: 'Người báo cho biết nước tràn vào nhà nhanh và hai bé nhỏ cần được đưa ra ngoài.' });
    expect(out.weather_impact).toBe('Dự báo 24 giờ tới có lượng mưa 42 mm. Chưa xác định được tác động cụ thể tại nơi báo tin.');
    expect(out.suggested_priority).toBe('P2');
  });

  it('keeps a valid 24-hour weather sentence and uses the fixed sentence without a forecast', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const fetch = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(geminiReply({ ...GEMINI_FACTS, weather_impact: 'Dự báo 24 giờ tới mưa lớn, nước có thể dâng thêm.' }))
      .mockResolvedValueOnce(geminiReply({ ...GEMINI_FACTS, weather_impact: 'Dự báo mưa lớn.' }));
    const worker = new AiAdvisoryService({} as DataSource);
    await expect(worker['extract'](job as never, sosText(forecast))).resolves.toMatchObject({
      weather_impact: 'Dự báo 24 giờ tới mưa lớn, nước có thể dâng thêm.',
    });
    await expect(worker['extract'](job as never, sosText(null))).resolves.toMatchObject({ weather_impact: NO_WEATHER_IMPACT });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('never lets the narrative change the priority', () => {
    const plain = assess({ description: DESCRIPTION }, validatedFacts(GEMINI_FACTS, { description: DESCRIPTION })!);
    const withTalk = assess({ description: DESCRIPTION }, validatedFacts({ ...GEMINI_FACTS, summary: 'Tóm tắt có chấm điểm P1 và cấp cứu gấp.' }, { description: DESCRIPTION })!);
    expect(withTalk.suggested_priority).toBe(plain.suggested_priority);
  });

  it('does not ask generic or already answered questions for a flooded home with children to evacuate', () => {
    const result = assess({ description: DESCRIPTION }, validatedFacts({ facts: [{ concept: 'EVACUATION', quote: 'hai bé nhỏ cần được đưa ra ngoài' }] }, { description: DESCRIPTION })!);
    expect(result.questions).not.toContain('Có ai bị thương, mắc kẹt hoặc gặp nguy hiểm không?');
    expect(result.questions).not.toContain('Có ai trong nhà không?');
    const bare = assess({ description: 'Nước tràn vào nhà rất nhanh' });
    expect(bare.suggested_priority).toBe('P2');
    expect(bare.priority_reasons[0]).toContain('Nước tràn vào nhà');
  });

  it('shows no self-citation on any rule', () => {
    for (const rule of TRIAGE_RULES) expect(rule.source ?? '').not.toMatch(/Reliva|§/u);
    const samples = [DESCRIPTION, 'Cây lớn chắn cửa, hai người trong nhà không thể ra ngoài.', 'Có người bị súng bắn và chảy máu rất nhiều', 'Không rõ tình hình', 'Đất sạt bít cửa, trong nhà còn người chưa ra được'];
    for (const description of samples) {
      const result = assess({ description });
      expect(result.source ?? '').not.toMatch(/Reliva|§/u);
    }
    // Trapped people cite the INSARAG guidelines; a plain evacuation request has no genuine source.
    expect(assess({ description: 'Cây lớn chắn cửa, hai người trong nhà không thể ra ngoài.' }).source).toBe('INSARAG Guidelines');
    expect(assess({ description: 'Cần sơ tán gấp khỏi khu vực' }).source).toBeNull();
    expect(assess({ description: 'Có người bị súng bắn và chảy máu rất nhiều' }).source).toBe('CDC Field Triage');
  });
});
