import { Logger } from '@nestjs/common';
import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import type { DataSource } from 'typeorm';
import { reliefInput } from '../src/ai/relief-priority';
import { AiAdvisoryService } from '../src/ai/ai-advisory.service';
import { aiInputHash, riskAttentionLevel } from '../src/ai/ai-risk';
import { aiAssessmentHash, enqueueAiAdvisory, isAiAdvisoryFresh } from '../src/ai/ai-advisory-input';
import { Registry } from 'prom-client';
import { registerGeminiMetrics } from '@c48/technical';
const job = { id: '00000000-0000-4000-8000-000000000001', request_id: 'request', description: 'Nước dâng, lối thoát đã ngập, mắc kẹt trên gác.', input_hash: aiInputHash('Nước dâng, lối thoát đã ngập, mắc kẹt trên gác.'), model: 'test', attempts: 1, claim_token: '00000000-0000-4000-8000-000000000099' };
const extraction = {
  rubric: { context: 'PERSON', person_evidence: 'mắc kẹt trên gác', severity: '100', exposure: '100', coping_loss: '100', trend: '50', forecast: 'UNKNOWN' },
  summary: 'Một hộ dân mắc kẹt trên gác khi nước dâng.', suggested_priority: 'P1',
  weather_impact: 'Chưa có dữ liệu thời tiết phù hợp.', indicators: [], facts: {}, confidence: 0.5,
  priority_score: 76, priority_reasons: ['Có người cần cứu hộ khẩn cấp.'],
};
const capturedGeminiResponse = JSON.parse(readFileSync(
  new URL('../../../../docs/backend/seed/fixtures/gemini-af1-f9-response-2026-10-27.json', import.meta.url), 'utf8',
)).extracted_json as Record<string, unknown>;
const capturedTrappedGeminiResponse = JSON.parse(readFileSync(
  new URL('../../../../docs/backend/seed/fixtures/gemini-af2-f6-response-2026-10-27.json', import.meta.url), 'utf8',
)).extracted_json as Record<string, unknown>;
describe('AI advisory worker lifecycle', () => {
  it('does not present an advisory from the old prompt as fresh', () => {
    const facts = { incidentCategoryCode: 'FLOOD', description: 'Có 4 người cần hỗ trợ.' };
    expect(isAiAdvisoryFresh({ request_version: 1, input_hash: aiAssessmentHash(facts, 1, 1) }, facts, 1)).toBe(true);
    expect(isAiAdvisoryFresh({ request_version: 1, input_hash: aiInputHash(JSON.stringify({ schema_version: 'v6', request_version: 1, work_cycle: 1,
      input_mode: 'SANITIZED_NARRATIVE', input: { incident_category_code: 'FLOOD', description: facts.description, people_affected: null, children_count: null,
        elderly_count: null, reporter_declared_danger: false, needs_rescue: false, needs_relief_supplies: false } })) }, facts, 1)).toBe(false);
  });
  beforeEach(() => { jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined); });
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_API_KEY;
    delete process.env.SCHEDULER_ENABLED;
    delete process.env.GEMINI_MAX_RETRIES;
    delete process.env.GEMINI_DAILY_CALL_LIMIT;
  });
  it.each(['Chưa có dữ liệu thời tiết phù hợp.', 'Không có bão lớn.', 'Có cảnh báo WARNING.'])('retains a Vietnamese summary and grounds weather: %s', async (weather_impact) => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const { priority_score, suggested_priority, ...payload } = extraction;
    const summary = 'Người báo cần hỗ trợ nhưng chưa kể thêm tình hình.';
    const raw = { ...payload, weather_impact, summary, priority_reasons: [] };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(raw) }] } }],
    }));
    const worker = new AiAdvisoryService({} as DataSource);
    const result = await worker['extract'](job, JSON.stringify({ sos: { description: '' },
      weather: { period: 'next_24_hours', stale: false, rain_24h_mm: 1, alerts: [] } }));
    expect(result).toMatchObject({ summary, priority_score: null, suggested_priority: null,
      weather_impact: expect.stringContaining('Dự báo 24 giờ tới'), priority_reasons: [expect.stringContaining('xác minh')] });
  });
  it('claims AI jobs when other schedulers are disabled', async () => {
    process.env.SCHEDULER_ENABLED = 'false';
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const transaction = jest.fn((work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const worker = new AiAdvisoryService({ transaction } as unknown as DataSource);
    worker.onModuleInit(); await new Promise((resolve) => setImmediate(resolve)); worker.onModuleDestroy();
    expect(transaction).toHaveBeenCalledTimes(1);
  });
  it('requires a bounded priority assessment in Gemini output', () => {
    const worker = new AiAdvisoryService({} as DataSource);
    expect(worker['validExtraction'](extraction)).toBe(true);
    expect(worker['validExtraction']({ ...extraction, priority_score: 101 })).toBe(false);
    expect(worker['validExtraction']({ ...extraction, suggested_priority: 'P3' })).toBe(false);
    expect(worker['validExtraction']({ ...extraction, priority_score: undefined })).toBe(false);
    expect(worker['validExtraction']({ ...extraction, indicators: ['FIRE'] })).toBe(false);
    expect(worker['validExtraction']({ ...extraction, priority_reasons: ['x'.repeat(161)] })).toBe(false);
    expect(worker['validExtraction']({ ...extraction, suggested_priority: null, priority_score: null, priority_reasons: ['Chưa đủ dữ kiện để đánh giá.'] })).toBe(true);
  });
  it('recovers missing derived fields and normalizes indicators from captured Gemini fixtures', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const fetch = jest.spyOn(globalThis, 'fetch');
    const fixtures = [
      { value: capturedGeminiResponse, expected: ['Cháy', 'Cần cứu hộ', 'Có trẻ em', 'Có người cao tuổi'] },
      { value: capturedTrappedGeminiResponse, expected: ['Có người mắc kẹt', 'Cần cứu hộ', 'Cần hàng cứu trợ', 'Có trẻ em', 'Có người cao tuổi'] },
    ];

    for (const fixture of fixtures) {
      const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
      const worker = new AiAdvisoryService({ query } as unknown as DataSource);
      jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ...fixture.value, ...extraction, indicators: fixture.value.indicators }) }] } }] }),
      } as Response);

      await worker['processOne']();

      expect(fetch).toHaveBeenCalledTimes(fixtures.indexOf(fixture) + 1);
      const requestBody = JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body)) as Record<string, unknown>;
      expect((requestBody.generationConfig as Record<string, unknown>).maxOutputTokens).toBe(2048);
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('dự báo 24 giờ tới');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('không viết thành mưa hoặc gió đã xảy ra trong 24 giờ qua');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('Weather_impact gồm đúng 2 câu ngắn');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('Gắn triệu chứng và nhu cầu với đúng nhóm');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('không tự đổi thành');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('không hướng dẫn điều phối viên làm gì');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('không ghép các trường dữ liệu bằng dấu phẩy');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('không viết họ mắc kẹt tại tầng trệt');
      expect(JSON.stringify(requestBody.systemInstruction)).toContain('thuộc P1 (76–100)');
      const completed = query.mock.calls.find(([sql]) => String(sql).includes("status='COMPLETED'"));
      expect(completed).toBeDefined();
      expect(String(completed?.[0])).toContain('claim_token=$3');
      expect(completed?.[1]?.[2]).toBe(job.claim_token);
      const saved = JSON.parse(String(completed?.[1]?.[1])) as Record<string, unknown>;
      expect(saved.indicators).toEqual(fixture.expected);
      expect(saved.priority_score).toBe(76);
      expect(saved.suggested_priority).toBe('P1');
      expect(saved.weather_impact).toBe('Chưa có dữ liệu thời tiết phù hợp.');
    }
  });
  it('rejects a missing weather assessment when a forecast exists and an explicitly inconsistent priority', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const fetch = jest.spyOn(globalThis, 'fetch');
    const { weather_impact: _omitted, ...withoutWeather } = extraction;
    for (const value of [withoutWeather, { ...extraction, suggested_priority: 'P4' }]) {
      fetch.mockResolvedValueOnce(Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
      }));
      const worker = new AiAdvisoryService({} as DataSource);
      await expect(worker['extract'](job, '{"sos":{"description":"Nước dâng"},"weather":{"rain_24h_mm":20}}')).rejects.toThrow('AI_INVALID_OUTPUT');
    }
  });
  it.each([401, 403, 429, 503])('falls back to the next Gemini key after provider status %s without putting keys in the URL', async (status) => {
    process.env.GEMINI_API_KEYS = '["first-key","second-key"]';
    const fetch = jest.spyOn(globalThis, 'fetch');
    fetch.mockResolvedValueOnce({ ok: false, status } as Response);
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(extraction) }] } }] }),
    } as Response);
    const worker = new AiAdvisoryService({} as DataSource);

    await expect(worker['extract'](job, '{"sos":{"description":"Nước đang dâng, mắc kẹt trên gác."}}')).resolves.toMatchObject(extraction);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0]?.[0])).not.toContain('first-key');
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ 'x-goog-api-key': 'first-key' });
    expect(fetch.mock.calls[1]?.[1]?.headers).toMatchObject({ 'x-goog-api-key': 'second-key' });
  });
  it('returns a non-retryable provider failure after every configured key is rate-limited', async () => {
    process.env.GEMINI_API_KEYS = '["first-key","second-key"]';
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 429 } as Response);
    const worker = new AiAdvisoryService({} as DataSource);

    await expect(worker['extract'](job, '{}')).rejects.toThrow('AI_PROVIDER_ERROR:429');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('claims an actually enqueued hash and sends sanitized narrative by default', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const facts = { version: 2, workCycle: 1, incidentCategoryCode: 'FLOOD', description: 'Tôi tên Nguyễn Văn An, số điện thoại 0912345678; nước lũ dâng nhanh; 4 người mắc kẹt.',
      peopleAffected: 3, childrenCount: 1, elderlyCount: 0, reporterDeclaredDanger: true, needsRescue: true, needsReliefSupplies: false };
    let inputHash = '';
    const query = jest.fn(async (sql: string, parameters: unknown[] = []) => {
      if (sql.includes('SELECT r.version')) return [facts];
      if (sql.includes('INSERT INTO ai_advisory')) { inputHash = String(parameters[2]); return []; }
      if (sql.includes('SELECT a.id')) return [{ ...job, ...facts, request_version: 2, latest_id: job.id, input_hash: inputHash }];
      if (sql.includes('INSERT INTO ai_daily_usage')) return [{ calls: 1 }];
      return [];
    });
    await enqueueAiAdvisory({ query } as never, job.request_id);
    const worker = new AiAdvisoryService({ query, transaction: async (work: (manager: unknown) => Promise<unknown>) => work({ query }) } as never);
    const extract = jest.spyOn(worker as unknown as { extract(job: unknown, text: string): Promise<typeof extraction> }, 'extract').mockResolvedValue(extraction);
    await worker['processOne']();
    expect(extract).toHaveBeenCalledTimes(1);
    expect(JSON.parse(extract.mock.calls[0]![1])).toMatchObject({
      sos: { incident_category_code: 'FLOOD', reporter_declared_danger: true,
        description: '[đã ẩn tên], số điện thoại [đã ẩn số điện thoại]; nước lũ dâng nhanh; 4 người mắc kẹt.' },
      weather: null,
    });
    expect(extract.mock.calls[0]![1]).not.toContain('Nguyễn Văn An');
    expect(extract.mock.calls[0]![1]).not.toContain('0912345678');
    expect(inputHash).toBe(aiAssessmentHash(facts, 2, 1));
    expect(query.mock.calls.find(([sql]) => sql.includes('INSERT INTO ai_daily_usage'))?.[1]).toEqual([0]);
  });
  it('sends queued SOS in one Gemini call and settles each job by id', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const second = { ...job, id: '00000000-0000-4000-8000-000000000002', claim_token: '00000000-0000-4000-8000-000000000098' };
    const third = { ...job, id: '00000000-0000-4000-8000-000000000003', claim_token: '00000000-0000-4000-8000-000000000097' };
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    const claim = jest.spyOn(worker as unknown as { claimJob(shared?: boolean): Promise<unknown> }, 'claimJob')
      .mockResolvedValueOnce(job).mockResolvedValueOnce(second).mockResolvedValueOnce(third).mockResolvedValue(undefined);
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ results: [{ id: 'S1', ...extraction }, { id: 'S3', ...extraction, rubric: { ...extraction.rubric, severity: '100', exposure: '25', trend: 'UNKNOWN' }, suggested_priority: 'P2', priority_score: 50 }] }) }] } }] }),
    } as Response);

    await worker['processOne']();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(claim.mock.calls.map(([shared]) => shared)).toEqual([undefined, true, true, true]);
    const statuses = query.mock.calls.filter(([sql]) => String(sql).includes('UPDATE ai_advisory'))
      .map(([sql, params]) => [String((params as unknown[])[0]), /COMPLETED/.test(String(sql)) ? 'COMPLETED' : 'FAILED']);
    expect(statuses).toEqual([[job.id, 'COMPLETED'], [second.id, 'FAILED'], [third.id, 'COMPLETED']]);
  });
  it('logs claim failure without database details and can run again', async () => {
    const transaction = jest.fn<() => Promise<undefined>>().mockRejectedValueOnce(new Error('secret connection string')).mockResolvedValueOnce(undefined);
    const worker = new AiAdvisoryService({ transaction } as unknown as DataSource);
    await worker['processOne'](); await worker['processOne']();
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.warn).toHaveBeenCalledWith('AI_ADVISORY_CLAIM_FAILED');
    expect(JSON.stringify(jest.mocked(Logger.prototype.warn).mock.calls)).not.toContain('secret');
  });
  it('retries network failures with a safe status and job identifier', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('key=secret and private description'));
    await worker['processOne']();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='QUEUED'"), [job.id, 30, job.claim_token]);
    expect(String(query.mock.calls[0]?.[0])).toContain('claim_token=$3');
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      'AI_PROVIDER_RETRY_SCHEDULED',
      `job:${job.id} attempt:1 delay_seconds:30 provider_status:NETWORK`,
    );
    expect(JSON.stringify(jest.mocked(Logger.prototype.warn).mock.calls)).not.toContain('secret');
  });
  it('does not spend another provider call on invalid Gemini output', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'not JSON' }] } }] }),
    } as Response);

    await worker['processOne']();

    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='FAILED'"), [job.id, 'AI_INVALID_OUTPUT', job.claim_token]);
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status='QUEUED'"))).toBe(false);
  });
  it.each([{ attempts: 1, delaySeconds: 30 }])(
    'requeues a transient Gemini failure after attempt $attempts with a $delaySeconds second delay', async ({ attempts, delaySeconds }) => {
      process.env.GEMINI_API_KEY = 'unit-test';
      const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
      const worker = new AiAdvisoryService({ query } as unknown as DataSource);
      jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue({ ...job, attempts });
      jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 503 } as Response);

      await worker['processOne']();

      expect(query).toHaveBeenCalledWith(expect.stringContaining("status='QUEUED'"), [job.id, delaySeconds, job.claim_token]);
      expect(query.mock.calls.some(([sql]) => String(sql).includes("status='FAILED'"))).toBe(false);
      expect(Logger.prototype.warn).toHaveBeenCalledWith(
        'AI_PROVIDER_RETRY_SCHEDULED',
        `job:${job.id} attempt:${attempts} delay_seconds:${delaySeconds} provider_status:503`,
      );
    },
  );
  it('fails after the configured retry is exhausted', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue({ ...job, attempts: 2 });
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 503 } as Response);

    await worker['processOne']();

    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='FAILED'"), [job.id, 'AI_PROVIDER_ERROR', job.claim_token]);
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status='QUEUED'"))).toBe(false);
  });
  it('uses GEMINI_MAX_RETRIES to limit attempts after the initial provider call', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    process.env.GEMINI_MAX_RETRIES = '1';
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue({ ...job, attempts: 2 });
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 503 } as Response);

    await worker['processOne']();

    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='FAILED'"), [job.id, 'AI_PROVIDER_ERROR', job.claim_token]);
  });
  it('does not retry permanent Gemini client errors', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 400 } as Response);

    await worker['processOne']();

    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='FAILED'"), [job.id, 'AI_PROVIDER_ERROR', job.claim_token]);
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status='QUEUED'"))).toBe(false);
  });
  it('does not automatically repeat a quota-limited provider call', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 429 } as Response);
    await worker['processOne']();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='FAILED'"), [job.id, 'AI_PROVIDER_ERROR', job.claim_token]);
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status='QUEUED'"))).toBe(false);
  });
  it('skips an unchanged old SOS before reserving a Gemini call', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const facts = { version: 2, workCycle: 1, incidentCategoryCode: 'TRAPPED', description: 'Nhà nổ tung, có người mắc kẹt.',
      peopleAffected: 1, childrenCount: 0, elderlyCount: 0, reporterDeclaredDanger: true, needsRescue: true, needsReliefSupplies: false };
    const oldJob = { ...job, ...facts, request_version: 2, latest_id: job.id,
      input_hash: aiAssessmentHash(facts, 2, 1), requestStatus: 'SUBMITTED',
      receivedAt: '2026-10-01T00:00:00.000Z', recentFactUpdate: false };
    const query = jest.fn(async (sql: string) => sql.includes('SELECT a.id') ? [oldJob] : []);
    const worker = new AiAdvisoryService({ transaction: async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }) } as never);
    expect(await worker['claimJob']()).toBeUndefined();
    expect(query.mock.calls.some(([sql]) => sql.includes("status='SKIPPED'"))).toBe(true);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO ai_daily_usage'))).toBe(false);
  });
  it('defers queued advisories until the next local day when the provider-call cap is reached', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    process.env.GEMINI_DAILY_CALL_LIMIT = '500';
    const facts = { version: 2, workCycle: 1, incidentCategoryCode: 'FLOOD', description: 'Bí mật cần giữ tại máy chủ',
      peopleAffected: 3, childrenCount: 1, elderlyCount: 0, reporterDeclaredDanger: true, needsRescue: true, needsReliefSupplies: false };
    const queuedJob = { ...job, attempts: 4, input_hash: aiAssessmentHash(facts, 2, 1), request_version: 2, latest_id: job.id,
      workCycle: 1, incidentCategoryCode: 'FLOOD', description: facts.description, peopleAffected: 3, childrenCount: 1,
      elderlyCount: 0, reporterDeclaredDanger: true, needsRescue: true, needsReliefSupplies: false };
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('SELECT a.id')) return [queuedJob];
      if (sql.includes('INSERT INTO ai_daily_usage')) return [];
      return [];
    });
    const transaction = async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query });
    const worker = new AiAdvisoryService({ query, transaction } as unknown as DataSource);
    const fetch = jest.spyOn(globalThis, 'fetch');

    await worker['processOne']();

    const deferral = query.mock.calls.find(([sql]) => sql.includes("AT TIME ZONE 'America/Los_Angeles'"));
    expect(deferral?.[0]).toContain("status='QUEUED'");
    expect(deferral?.[1]).toEqual([job.id]);
    expect(fetch).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith('AI_DAILY_LIMIT_RETRY_SCHEDULED', `job:${job.id}`);
  });
  it('retries result persistence without repeating the provider call', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockRejectedValueOnce(new Error('DB unavailable')).mockResolvedValueOnce([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    const extract = jest.spyOn(worker as unknown as { extract(): Promise<typeof extraction> }, 'extract').mockResolvedValue(extraction);
    await worker['processOne']();
    expect(query).toHaveBeenCalledTimes(2); expect(extract).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.warn).toHaveBeenCalledWith('AI_ADVISORY_PERSIST_FAILED', `job:${job.id}`);
  });
  it('bounds persistence retries and leaves the durable lease for recovery', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockRejectedValue(new Error('DB credentials'));
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    jest.spyOn(worker as unknown as { extract(): Promise<typeof extraction> }, 'extract').mockResolvedValue(extraction);
    await expect(worker['processOne']()).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls.every(([sql]) => String(sql).includes("status='COMPLETED'"))).toBe(true);
    expect(JSON.stringify(jest.mocked(Logger.prototype.warn).mock.calls)).not.toContain('credentials');
  });
  it('recovers expired leases before claiming and preserves the one-call bound', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const transaction = async (work: (manager: unknown) => Promise<unknown>) => work({ query });
    const worker = new AiAdvisoryService({ transaction } as unknown as DataSource);
    await worker['processOne']();
    expect(query.mock.calls[0]?.[0]).toMatch(/status=CASE.*claim_token=NULL.*status='PROCESSING'.*lease_until<now\(\)/s);
    expect(query.mock.calls[0]?.[1]).toEqual([1]);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringMatching(/a.status='QUEUED'.*a.lease_until IS NULL.*a.lease_until<=now\(\)/s));
  });
  it('reclaims an expired job with a new claim token and increments the provider-attempt count', async () => {
    process.env.GEMINI_API_KEY = 'unit-test';
    const facts = { version: 2, workCycle: 1, incidentCategoryCode: 'FLOOD', description: 'Không gửi mặc định',
      peopleAffected: 3, childrenCount: 1, elderlyCount: 0, reporterDeclaredDanger: true, needsRescue: true, needsReliefSupplies: false };
    const candidate = { ...job, ...facts, attempts: 1, request_version: 2, latest_id: job.id,
      input_hash: aiAssessmentHash(facts, 2, 1) };
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('SELECT a.id')) return [candidate];
      if (sql.includes('INSERT INTO ai_daily_usage')) return [{ calls: 1 }];
      return [];
    });
    const worker = new AiAdvisoryService({ query, transaction: async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }) } as never);

    const claimed = await worker['claimJob']();

    expect(claimed).toMatchObject({ id: job.id, attempts: 2 });
    expect(claimed?.claim_token).toMatch(/^[0-9a-f-]{36}$/u);
    const claim = query.mock.calls.find(([sql]) => String(sql).includes('attempts=attempts+1'));
    expect(claim?.[0]).toContain('claim_token=$2');
    expect(claim?.[1]).toEqual([job.id, claimed?.claim_token, 45, 'v32']);
  });
});

describe('AI advisory local fallback (Ollama)', () => {
  const geminiUrl = (url: unknown) => String(url).startsWith('https://generativelanguage.googleapis.com/');
  const ollamaReply = (value: Record<string, unknown>) => ({ ok: true, json: async () => ({ message: { content: JSON.stringify(value) } }) } as Response);
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    process.env.GEMINI_API_KEY = 'unit-test';
    process.env.OLLAMA_BASE_URL = 'http://ollama:11434';
    process.env.OLLAMA_MODEL = 'qwen3.5:0.8b-q8_0';
    process.env.AI_FALLBACK_HEDGE_MS = '0';
    process.env.GEMINI_MODEL = job.model;
  });
  afterEach(() => {
    jest.restoreAllMocks();
    for (const name of ['GEMINI_API_KEY', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL', 'AI_FALLBACK_HEDGE_MS', 'GEMINI_MODEL']) delete process.env[name];
  });

  it('saves the fallback answer with its model when Gemini is rate-limited, then serves from the fallback during the cooldown', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    const claim = jest.spyOn(worker as unknown as { claimJob(shares?: boolean): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      geminiUrl(url) ? { ok: false, status: 429 } as Response : ollamaReply(extraction));

    await worker['processOne']();

    const completed = query.mock.calls.find(([sql]) => String(sql).includes("status='COMPLETED'"));
    expect(completed?.[1]?.[3]).toBe('qwen3.5:0.8b-q8_0');
    expect(JSON.parse(String(completed?.[1]?.[1]))).toMatchObject({ ...extraction, ai_source: 'FALLBACK' });
    const ollamaBody = JSON.parse(String(fetch.mock.calls.find(([url]) => !geminiUrl(url))?.[1]?.body)) as Record<string, unknown>;
    expect(ollamaBody).toMatchObject({ model: 'qwen3.5:0.8b-q8_0', think: false });

    fetch.mockClear();
    await worker['processOne']();
    expect(claim).toHaveBeenLastCalledWith(true); // no Gemini call reserved against the daily cap
    expect(fetch.mock.calls.some(([url]) => geminiUrl(url))).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses one relief schema for Gemini and the fallback, and rejects malformed fallback facts', async () => {
    const report = { ...job, needsRescue: false, needsReliefSupplies: true, reliefItemsText: 'gạo',
      description: 'Đã hết gạo. Tiếp tế bình thường.', peopleAffected: 4, childrenCount: 0, elderlyCount: 0 };
    const worker = new AiAdvisoryService({} as DataSource);
    const facts = {
      items: [{ name: 'gạo', category: 'FOOD', shortage: 'DEPLETED', evidence: 'Đã hết gạo.',
        quantity: '', unit: '', supply_access: 'UNKNOWN', access_evidence: '' }],
      supply_access: 'NORMAL', access_evidence: 'Tiếp tế bình thường.',
    };
    const text = JSON.stringify({ relief: reliefInput(report) });
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      geminiUrl(url) ? new Response(null, { status: 503 }) : ollamaReply(facts));
    const result = await worker['extract'](report as never, text);
    expect(result).toMatchObject({ ai_source: 'FALLBACK', suggested_priority: 'P2', relief_item_lines: [{ name: 'gạo' }] });
    expect(fetch.mock.calls.filter(([url]) => geminiUrl(url))).toHaveLength(1);
    expect(fetch.mock.calls.find(([url]) => !geminiUrl(url))?.[1]?.body).not.toContain('reporter_declared_danger');
    fetch.mockResolvedValue(ollamaReply({ items: 'invalid' }));
    await expect(worker['fallbackExtract'](text)).rejects.toThrow('AI_INVALID_OUTPUT');
  });

  it('keeps the Gemini answer and stores no fallback model when Gemini succeeds', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue(job);
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => geminiUrl(url)
      ? { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(extraction) }] } }] }) } as Response
      : ollamaReply({ ...extraction, summary: 'Kết quả dự phòng không được dùng ở đây.' }));

    await worker['processOne']();

    const completed = query.mock.calls.find(([sql]) => String(sql).includes("status='COMPLETED'"));
    expect(completed?.[1]?.[3]).toBeNull();
    expect(JSON.parse(String(completed?.[1]?.[1]))).not.toHaveProperty('ai_source');
  });

  it('applies the same Vietnamese validation to the fallback and keeps the Gemini error when both fail', async () => {
    const worker = new AiAdvisoryService({} as DataSource);
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      geminiUrl(url) ? { ok: false, status: 503 } as Response : ollamaReply({ ...extraction, summary: 'English only summary without marks' }));
    await expect(worker['extract'](job as never, '{}')).rejects.toThrow('AI_PROVIDER_RETRYABLE:503');
  });

  it('extends the claim lease to cover the fallback timeout', () => {
    expect(new AiAdvisoryService({} as DataSource)['leaseSeconds']()).toBe(45 + 90); // hedge 0 s + timeout 90 s
  });
});

describe('AI advisory Gemini backup model and routing', () => {
  const geminiModelOf = (url: unknown) => /\/models\/([^:]+):generateContent/u.exec(decodeURIComponent(String(url)))?.[1];
  const geminiReply = (value: Record<string, unknown>) =>
    ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }) } as Response);
  const ollamaReply = (value: Record<string, unknown>) => ({ ok: true, json: async () => ({ message: { content: JSON.stringify(value) } }) } as Response);
  const env = { GEMINI_API_KEY: 'unit-test', GEMINI_BACKUP_MODEL: 'gemini-backup' };
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    Object.assign(process.env, env);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    for (const name of [...Object.keys(env), 'OLLAMA_BASE_URL', 'OLLAMA_MODEL', 'AI_FALLBACK_HEDGE_MS', 'AI_FALLBACK_AFTER_FAILURES']) delete process.env[name];
  });

  it('answers with the backup model when the primary is rate-limited, records it, and skips the paused primary next time', async () => {
    const registry = new Registry();
    registerGeminiMetrics(registry);
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue({ ...job, model: 'gemini-primary' });
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      geminiModelOf(url) === 'gemini-primary' ? { ok: false, status: 429 } as Response : geminiReply(extraction));

    await worker['processOne']();

    expect(fetch.mock.calls.map(([url]) => geminiModelOf(url))).toEqual(['gemini-primary', 'gemini-backup']);
    const completed = query.mock.calls.find(([sql]) => String(sql).includes("status='COMPLETED'"));
    expect(completed?.[1]?.[3]).toBe('gemini-backup');
    expect(JSON.parse(String(completed?.[1]?.[1]))).toMatchObject({ ai_source: 'GEMINI_BACKUP' });
    const metrics = await registry.metrics();
    expect(metrics).toContain('c48_ai_advisory_results_total{source="gemini_backup",outcome="completed"} 1');
    expect(metrics).toContain('c48_gemini_model_cooldown{model="gemini-primary"} 1');

    fetch.mockClear();
    await worker['processOne']();
    expect(fetch.mock.calls.map(([url]) => geminiModelOf(url))).toEqual(['gemini-backup']);
  });

  it('uses the primary model alone when it answers', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue({ ...job, model: 'gemini-primary' });
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(geminiReply(extraction));
    await worker['processOne']();
    expect(fetch).toHaveBeenCalledTimes(1);
    const completed = query.mock.calls.find(([sql]) => String(sql).includes("status='COMPLETED'"));
    expect(completed?.[1]?.[3]).toBeNull();
  });

  it('also tries the backup model after invalid output, and returns the last error when both fail', async () => {
    const worker = new AiAdvisoryService({} as DataSource);
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      geminiModelOf(url) === 'gemini-primary' ? geminiReply({ summary: 'bad' }) : { ok: false, status: 503 } as Response);
    await expect(worker['extract']({ ...job, model: 'gemini-primary' } as never, '{}')).rejects.toThrow('AI_PROVIDER_RETRYABLE:503');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('sends a job that already failed straight to the local fallback without calling Gemini', async () => {
    Object.assign(process.env, { OLLAMA_BASE_URL: 'http://ollama:11434', OLLAMA_MODEL: 'qwen-test', AI_FALLBACK_AFTER_FAILURES: '1' });
    const query = jest.fn<(sql: string, parameters?: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    const claim = jest.spyOn(worker as unknown as { claimJob(shares?: boolean): Promise<typeof job> }, 'claimJob')
      .mockResolvedValue({ ...job, model: 'gemini-primary', attempts: 2 });
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(ollamaReply(extraction));

    await worker['processOne']();

    expect(claim).toHaveBeenCalledTimes(1); // no batch neighbours ride along
    expect(fetch.mock.calls.some(([url]) => geminiModelOf(url))).toBe(false);
    const completed = query.mock.calls.find(([sql]) => String(sql).includes("status='COMPLETED'"));
    expect(completed?.[1]?.[3]).toBe('qwen-test');
  });

  it('keeps a first attempt on Gemini even when the fallback is configured', async () => {
    Object.assign(process.env, { OLLAMA_BASE_URL: 'http://ollama:11434', OLLAMA_MODEL: 'qwen-test', AI_FALLBACK_HEDGE_MS: '60000' });
    const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]);
    const worker = new AiAdvisoryService({ query } as unknown as DataSource);
    jest.spyOn(worker as unknown as { claimJob(): Promise<typeof job> }, 'claimJob').mockResolvedValue({ ...job, model: 'gemini-primary', attempts: 1 });
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(geminiReply(extraction));
    await worker['processOne']();
    expect(fetch.mock.calls.map(([url]) => geminiModelOf(url))).toEqual(['gemini-primary']);
  });
});

it.each([[45, 'HIGH', 'P2'], [70, 'HIGH', 'P2'], [75, 'HIGH', 'P2'], [76, 'CRITICAL', 'P1']] as const)(
  'maps %i consistently for rule and model', (score, level, priority) => {
    const worker = new AiAdvisoryService({} as DataSource);
    expect(riskAttentionLevel(score)).toBe(level);
    expect(worker['validExtraction']({ ...extraction, priority_score: score, suggested_priority: priority })).toBe(true);
    expect(worker['validExtraction']({ ...extraction, priority_score: score, suggested_priority: priority === 'P1' ? 'P2' : 'P1' })).toBe(false);
  });
