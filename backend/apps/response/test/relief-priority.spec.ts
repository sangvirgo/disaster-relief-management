import { aiAssessmentHash } from '../src/ai/ai-advisory-input';
import { extractReliefAdvisory, mergeRelief, reliefInput, reliefRules, scoreRelief, validateRelief, type ReliefFacts } from '../src/ai/relief-priority';
import { riskAttentionLevel } from '../src/ai/ai-risk';
import { assessFastTrack, ruleAdvisory } from '../src/operations/request-operations.fast-track';
import { aiPriorityAdvisory } from '../src/ai/ai-priority-advisory';

type Item = ReliefFacts['items'][number];
const item = (category: Item['category'], shortage: Item['shortage']): Item => ({
  name: 'hàng cứu trợ', category, shortage, evidence: '', quantity: '', unit: '', supply_access: 'UNKNOWN', access_evidence: '',
});
const input = {
  incidentCategoryCode: 'FLOOD', needsRescue: false, needsReliefSupplies: true,
  peopleAffected: 4, childrenCount: 0, elderlyCount: 0,
};

const cases: Array<[string, Item[], ReliefFacts['supply_access'], number, number, string | null, number | null, boolean]> = [
  ['R01', [item('WATER', 'DEPLETED')], 'ISOLATED', 4, 0, 'P1', 80, false],
  ['R02', [item('FOOD', 'DEPLETED')], 'NORMAL', 5, 1, 'P2', 63, false],
  ['R03', [item('WATER', 'SHORT')], 'NORMAL', 4, 0, 'P3', 40, false],
  ['R04', [item('SHELTER', 'SUFFICIENT_RESERVE')], 'NORMAL', 4, 0, 'P4', 15, false],
  ['R05', [item('WATER', 'SUFFICIENT_RESERVE')], 'NORMAL', 4, 0, 'P4', 30, false],
  ['R06', [item('FOOD', 'UNKNOWN'), item('WATER', 'UNKNOWN')], 'UNKNOWN', 4, 0, 'P3', 40, true],
  ['R07', [item('FOOD', 'DEPLETED'), item('WATER', 'SHORT')], 'NORMAL', 4, 0, 'P2', 55, false],
  ['R08', [item('WATER', 'SHORT')], 'NORMAL', 4, 0, 'P3', 40, false],
  ['R09', [item('WATER', 'DEPLETED')], 'UNKNOWN', 4, 0, 'P2', 60, true],
  ['R10', [item('WATER', 'DEPLETED')], 'DISRUPTED', 4, 0, 'P2', 75, false],
  ['R11', [item('FOOD', 'DEPLETED')], 'DISRUPTED', 10, 0, 'P1', 76, false],
  ['R12', [item('FOOD', 'UNKNOWN')], 'UNKNOWN', 3, 0, 'P3', 35, true],
  ['R13', [item('INFANT_FOOD', 'DEPLETED')], 'NORMAL', 5, 1, 'P2', 68, false],
  ['R14', [item('UNKNOWN', 'UNKNOWN')], 'UNKNOWN', 4, 0, null, null, true],
];

it.each(cases)('scores relief case %s per item', (_id, items, access, people, children, priority, score, insufficient) => {
  const facts = reliefInput({ ...input, peopleAffected: people, childrenCount: children, description: 'Sập nhà, mắc kẹt.' });
  expect(scoreRelief({ items, supply_access: access, access_evidence: '' }, facts)).toMatchObject({ priority, score, insufficient });
});

it.each([
  [19, 'STANDARD'], [20, 'ELEVATED'], [44, 'ELEVATED'], [45, 'HIGH'], [75, 'HIGH'], [76, 'CRITICAL'],
])('places %i in the correct band', (score, level) => expect(riskAttentionLevel(score)).toBe(level));

it('retains the urgent keyword guard but blocks fast-track when supplies are unclear', () => {
  const facts = { ...input, reliefItemsText: '1 kí gạo', description: 'Nhà sập. Có người mắc kẹt.', reporterDeclaredDanger: true };
  const rule = ruleAdvisory(facts);
  expect(assessFastTrack({ status: 'SUBMITTED', peopleAffected: 4, reviewLane: 'NORMAL', declaredDanger: true,
    ruleAdvisory: rule, aiAdvisory: null,
  })).toMatchObject({ suggested_priority: 'P1', eligible: false, blockers: ['INSUFFICIENT_DATA'] });
  expect(rule.score).toBeNull();
});

it('grounds provider output and keeps negated and fabricated claims out', () => {
  const facts = reliefInput({ ...input, reliefItemsText: 'nước uống', description: 'Chưa hết nước uống.' });
  const model = {
    items: [{ ...item('WATER', 'DEPLETED'), name: 'nước uống', evidence: 'Chưa hết nước uống.' }],
    supply_access: 'ISOLATED', access_evidence: 'Không nhận được hàng.',
  };
  expect(validateRelief(model, facts)).toMatchObject({ items: [{ shortage: 'UNKNOWN' }], supply_access: 'UNKNOWN' });
  expect(() => extractReliefAdvisory({ items: 'invalid' }, facts)).toThrow('AI_INVALID_OUTPUT');
});

it('applies item-specific access and keeps complete P1 even with another unknown item', () => {
  const facts = {
    items: [{ ...item('WATER', 'DEPLETED'), supply_access: 'ISOLATED' as const }, item('UNKNOWN', 'UNKNOWN')],
    supply_access: 'NORMAL' as const, access_evidence: '',
  };
  expect(scoreRelief(facts, reliefInput(input))).toMatchObject({ priority: 'P1', score: 80, insufficient: false });
  const food = { ...item('FOOD', 'DEPLETED'), name: 'Gạo' };
  expect(scoreRelief({ ...facts, items: [{ ...facts.items[0]!, shortage: 'SHORT' }, food] }, reliefInput(input)))
    .toMatchObject({ priority: 'P2', score: 60, insufficient: false });
});

it('scores conflicts as unknown and uses the same merged result for Fast-track', () => {
  const facts = { ...input, reliefItemsText: 'gạo', description: 'Đã hết gạo. Còn đủ gạo, chỉ xin dự phòng.' };
  const request = reliefInput(facts);
  const model = {
    items: [{ ...item('FOOD', 'DEPLETED'), name: 'gạo', evidence: 'Đã hết gạo.' }],
    supply_access: 'UNKNOWN' as const, access_evidence: '',
  };
  expect(mergeRelief(reliefRules(request), model)).toMatchObject({ conflict: true, items: [{ shortage: 'UNKNOWN' }] });
  const advisory = aiPriorityAdvisory({ status: 'COMPLETED', extracted_json: extractReliefAdvisory(model, request) });
  expect(assessFastTrack({ status: 'VERIFYING', reviewLane: 'NORMAL', peopleAffected: 4, ruleAdvisory: ruleAdvisory(facts), aiAdvisory: advisory }))
    .toMatchObject({ suggested_priority: 'P3', eligible: false, blockers: ['INSUFFICIENT_DATA'] });
});

it('refreshes on new goods or declared danger and excludes official priority', () => {
  const initial = { ...input, reliefItemsText: 'gạo', priority: 'P1' };
  const officialChanged = { ...initial, priority: 'P4' };
  expect(aiAssessmentHash({...initial, reporterDeclaredDanger:true},1,1)).not.toBe(aiAssessmentHash({...initial, reporterDeclaredDanger:false},1,1));
  expect(aiAssessmentHash(initial, 1, 1)).toBe(aiAssessmentHash(officialChanged, 1, 1));
  expect(aiAssessmentHash({ ...initial, reliefItemsText: 'nước' }, 1, 1)).not.toBe(aiAssessmentHash(initial, 1, 1));
});

it('leaves unrelated explicit material out of the advisory even if the model labels it as supplies', () => {
  const name = 'con cu giả';
  const text = `tôi cần 1 ${name} to`;
  const request = reliefInput({ ...input, reliefItemsText: text });
  const result = extractReliefAdvisory({
    items: [{ ...item('HOUSEHOLD', 'DEPLETED'), name, evidence: text }],
    supply_access: 'UNKNOWN', access_evidence: '',
  }, request);
  expect(result).toMatchObject({
    suggested_priority: null,
    relief_item_lines: [],
    priority_reasons: ['Chưa xác định được nhu cầu hàng cứu trợ từ thông tin đã cung cấp.'],
  });
  expect(JSON.stringify(result)).not.toContain(name);
});

it('retains a valid item in an otherwise off-topic report', () => {
  const request = reliefInput({ ...input, reliefItemsText: 'đồ chơi tình dục và 1 chai nước uống' });
  const result = extractReliefAdvisory({
    items: [],
    supply_access: 'UNKNOWN', access_evidence: '',
  }, request);
  expect(result).toMatchObject({ suggested_priority: 'P3', relief_facts: { items: [{ name: 'nước uống', category: 'WATER' }] } });
  expect(JSON.stringify(result)).not.toContain('đồ chơi tình dục');
});
