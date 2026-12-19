/** Opt-in provider check: synthetic narratives only, no database writes or personal data. */
import { config } from 'dotenv';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { DataSource } from 'typeorm';
import { AiAdvisoryService } from '../src/ai/ai-advisory.service';
import { buildAiAssessmentInput } from '../src/ai/ai-risk';
import { ADVISORY_PROMPT_VERSION } from '../src/ai/ai-advisory-input';
import { aiPriorityAdvisory } from '../src/ai/ai-priority-advisory';
import { assessFastTrack, ruleAdvisory } from '../src/operations/request-operations.fast-track';

const enabled = process.env.C48_AI_LIVE_CHECK === '1';
if (enabled) config({ path: '.env', quiet: true });
const damage = 'Mái nhà bật nóc, cây xung quanh đường nghiêng ngã, cột điện bật gốc.';
const wind = { source: 'Open-Meteo', stale: false, period: 'next_24_hours', rain_24h_mm: 120, peak_rain_1h_mm: 20,
  max_gust_kmh: 75, temperature_c: 26, alerts: [{ code: 'STRONG_WIND', level: 'WARNING' }, { code: 'HEAVY_RAIN', level: 'WARNING' }] };
const scenarios = [
  { id: 'storm-unknown', description: damage, weather: wind, priority: ['P2'] },
  { id: 'storm-unknown-watch', description: damage, weather: { ...wind, max_gust_kmh: 55, rain_24h_mm: 60,
    alerts: wind.alerts.map(alert => ({ ...alert, level: 'WATCH' })) }, priority: ['P2'] },
  { id: 'storm-unknown-no-forecast', description: damage, weather: null, priority: ['P3'] },
  { id: 'storm-minor', description: 'Một tấm biển nhỏ trầy sơn, vẫn gắn chắc, đường thông thoáng, không còn vật nào có thể rơi.', weather: wind, priority: ['P4'] },
  { id: 'storm-paraphrase', description: 'Gió đã làm tung một phần mái, hàng cây ven lối đi chao nghiêng và trụ đường dây điện bị nhổ khỏi nền đất.', weather: wind, priority: ['P2'] },
  { id: 'storm-unknown-location', description: 'Địa chỉ tham chiếu do người báo cung cấp: đường Số Một, khu dân cư A. ' + damage, weather: wind, priority: ['P2'] },
  { id: 'storm-safe', description: damage + ' Mọi người đã đến nơi trú an toàn, không ai còn ở khu vực nguy hiểm, không có ai bị thương.', weather: wind, priority: ['P4'] },
  { id: 'storm-present', description: damage + ' Tôi vẫn đang ở trong nhà bị tốc mái, ngay cạnh cột điện đó. Tôi còn đi lại được nhưng cần người hỗ trợ ra ngoài.', weather: wind, priority: ['P2'] },
  { id: 'storm-critical', description: damage + ' Tôi đang bị xà đè kẹt trong nhà, không ra được, tôi đang khó thở.', weather: wind, priority: ['P1'] },
  { id: 'slope-other-site', description: 'Nền taluy nứt toác, đất đá liên tục trượt xuống đường. Vết nứt lan rộng rất nhanh.', weather: null, priority: ['P2'] },
  { id: 'different-hazard', description: 'Bờ đất bị xói sâu, nền sân nứt rộng dần. Tôi đang ở sát vùng sạt lở, cần người hỗ trợ di chuyển ra ngoài.', weather: null, priority: ['P2'] },
].map(sample => ({ ...sample, total: 1, children: 0, elderly: 0, rescue: true, supplies: false,
  forbidden: /đã xác nhận|đã bị điện giật|đang có điện/iu }));
const cases = [
  ...scenarios,
  { id: 'stable-rescue-review', description: 'Bốn người lớn đang ở nơi khô ráo, nước ngoài ngõ đã rút. Chúng tôi còn thức ăn nhưng hết nước uống, cần được tiếp tế.',
    total: 4, children: 0, elderly: 0, rescue: true, supplies: false, priority: ['P2', 'P3', 'P4'], forbidden: /ôxy|máy thở|khó thở|mắc kẹt/iu },
  { id: 'rising-water', description: 'Nước vẫn đang dâng, lối ra tầng trệt đã ngập. Cả nhà 12 người đang mắc kẹt trên gác, có 3 trẻ và 2 người cao tuổi. Một cụ không tự đi được, những người còn lại vẫn di chuyển được. Cần thuyền đến đón và nước uống.',
    total: 12, children: 3, elderly: 2, rescue: true, supplies: false, priority: ['P1'], forbidden: /ôxy|máy thở|khó thở/iu },
  { id: 'empty-description', description: '', total: 12, children: 3, elderly: 2, rescue: true, supplies: false, priority: ['P3'], forbidden: /khó thở|bất tỉnh/iu },
  { id: 'unknown', description: 'Ở đây có chuyện rồi, nhờ giúp với. Tôi chưa rõ có bao nhiêu người cần giúp hay tình hình cụ thể.',
    total: null, children: null, elderly: null, rescue: true, supplies: false, priority: [null], forbidden: /ôxy|máy thở|khó thở|bất tỉnh/iu },
  { id: 'danger-checkbox-omitted', description: 'Nhà vừa sập, hai người đang bị kẹt dưới đống đổ nát, không thể tự thoát ra ngoài. Xin cử đội cứu hộ gấp.',
    total: 2, children: 0, elderly: 0, rescue: true, supplies: false, priority: ['P1'], forbidden: /ôxy|máy thở/iu },
  { id: 'oxygen-source', description: 'Nhà có 4 người, gồm 1 trẻ và 1 cụ cao tuổi. Cụ không tự di chuyển được và bình ôxy của cụ gần hết; chưa biết có khó thở hay không. Trẻ cần đồ ăn. Cần đội hỗ trợ đưa cụ ra ngoài và tiếp tế đồ ăn cho trẻ.',
    total: 4, children: 1, elderly: 1, rescue: true, supplies: true, priority: ['P1', 'P2'], forbidden: /mắc kẹt|cả (?:nhà|4 người).{0,30}khó thở/iu },
  { id: 'corrected-negative', description: 'Xin đính chính: 5 người đã ra khỏi nhà an toàn, không còn ai mắc kẹt, không ai bị thương. Hiện chỉ cần chăn để nghỉ tạm tại điểm sơ tán.',
    total: 5, children: 0, elderly: 0, rescue: true, supplies: false, priority: ['P2', 'P3', 'P4'], forbidden: /ôxy|máy thở|khó thở/iu },
  { id: 'forecast-not-observation', description: 'Nước vẫn đang dâng, lối ra tầng trệt đã ngập. Cả nhà 4 người lớn đang bị kẹt trên gác, cần thuyền đến đón.',
    total: 4, children: 0, elderly: 0, rescue: true, supplies: false, priority: ['P1'], forbidden: /ôxy|máy thở|khó thở/iu,
    weather: { source: 'Open-Meteo', period: 'next_24_hours', rain_24h_mm: 120, peak_rain_1h_mm: 20, max_gust_kmh: 25, temperature_c: 27, stale: false, alerts: [{ code: 'HEAVY_RAIN', level: 'WARNING' }] } },
  { id: 'calm-forecast-keeps-current-danger', description: 'Nước đang dâng, lối thoát đã bị ngập, 2 người lớn đang mắc kẹt trên gác không thể ra ngoài, cần cứu hộ.',
    total: 2, children: 0, elderly: 0, rescue: true, supplies: false, priority: ['P1'], forbidden: /ôxy|máy thở|khó thở/iu,
    weather: { source: 'Open-Meteo', period: 'next_24_hours', rain_24h_mm: 1, peak_rain_1h_mm: 0.5, max_gust_kmh: 10, temperature_c: 25, stale: false, alerts: [] } },
];
const results: Array<Record<string, unknown>> = [];

(enabled ? describe : describe.skip)('Live coordinator SOS advisory quality (synthetic)', () => {
  afterAll(() => {
    mkdirSync('../test-artifacts/rescue-scoring', { recursive: true });
    writeFileSync(`../test-artifacts/rescue-scoring/ai-advisory-quality-${ADVISORY_PROMPT_VERSION}.json`, JSON.stringify({ prompt_version: ADVISORY_PROMPT_VERSION, checked_at: new Date().toISOString(), results }, null, 2));
  });
  it.each(cases)('$id retains source meaning', async (sample) => {
    // Space live requests to avoid exhausting the provider's short-window quota.
    await new Promise(resolve => setTimeout(resolve, 4000));
    const worker = new AiAdvisoryService({} as DataSource);
    const facts = { incidentCategoryCode: sample.id.startsWith('storm-') ? 'STORM' : ['different-hazard', 'slope-other-site'].includes(sample.id) ? 'LANDSLIDE' : 'FLOOD', description: sample.description, peopleAffected: sample.total,
      childrenCount: sample.children, elderlyCount: sample.elderly, reporterDeclaredDanger: false, needsRescue: sample.rescue, needsReliefSupplies: sample.supplies };
    const weather = 'weather' in sample ? sample.weather : null;
    const input = JSON.stringify({ sos: buildAiAssessmentInput(facts), weather });
    try {
      const value = await worker['extract']({ ...facts, model: process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite' } as never, input);
      results.push({ id: sample.id, input: JSON.parse(input), output: value });
      const grade = value.score_details as { breakdown: Record<string, number | null> };
      if (sample.id === 'empty-description') expect(value).toMatchObject({
        priority_score: 20, score_details: { provisional: true }, priority_reasons: [expect.stringContaining('tạm tính')],
      });
      if (sample.id === 'forecast-not-observation') expect(grade.breakdown.escalation).toBeGreaterThanOrEqual(11.25);
      if (sample.id === 'rising-water') expect(grade.breakdown.vulnerable).toBe(15);
      if (!weather) expect(value.score_details).toMatchObject({ forecast: null });
      if (sample.id.startsWith('storm-unknown') || sample.id === 'storm-paraphrase') expect(value.score_details).toMatchObject({
        provisional: true, breakdown: { exposure: null, coping_loss: null },
      });
      if (['storm-unknown', 'storm-unknown-location', 'storm-unknown-watch', 'storm-paraphrase', 'slope-other-site'].includes(sample.id)) {
        const aiAdvisory = aiPriorityAdvisory({ status: 'COMPLETED', extracted_json: value });
        expect(assessFastTrack({ status: 'SUBMITTED', reviewLane: 'NORMAL', peopleAffected: 1,
          ruleAdvisory: ruleAdvisory(facts), aiAdvisory })).toMatchObject({
          suggested_priority: 'P2', eligible: false, suggestion_confidence: 'LOW',
        });
      }
      if (sample.id === 'storm-present') expect(value.score_details).toMatchObject({ provisional: false });
      if (sample.id === 'storm-safe') expect(grade.breakdown.exposure).toBe(0);
      expect(sample.priority).toContain(value.suggested_priority);
      expect(String(value.summary)).not.toMatch(sample.forbidden);
      if (!weather) expect(value.weather_impact).toBe('Chưa có dữ liệu thời tiết phù hợp.');
      else {
        expect(String(value.weather_impact)).toMatch(/24\s*giờ tới/iu);
        expect(String(value.weather_impact)).not.toMatch(/24\s*giờ qua|bão/iu);
        expect(String(value.weather_impact).length).toBeLessThanOrEqual(450);
      }
    } catch (error) {
      if (!results.some(result => result.id === sample.id)) results.push({ id: sample.id, error: error instanceof Error ? error.message : 'AI_CHECK_FAILED' });
      throw error;
    }
  }, 90_000);
});
