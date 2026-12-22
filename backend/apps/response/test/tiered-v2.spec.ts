import { aiPriorityAdvisory } from '../src/ai/ai-priority-advisory';
import { assess, caseFor, decide, validatedFacts, responseSchema } from '../src/ai/tiered-v2';
import { classifyByKeywords } from '../src/ai/triage-policy';
import { assessFastTrack, ruleAdvisory } from '../src/operations/request-operations.fast-track';

const blocked = 'Cây lớn chắn cửa, hai người trong nhà không thể ra ngoài.';
it.each([
  ['có người bị súng bắn và đang chảy máu rất nhiều', 'P1'],
  ['mái tôn xuyên qua người', 'P1'],
  [blocked, 'P2'],
  ['không ai bị kẹt', 'P4'],
  ['Bất tỉnh, nay mọi người đã an toàn', 'P4'],
  ['Có người mê man', 'P1'],
  ['Không rõ tình hình', null],
])('applies the safety table to %s', (description, priority) => {
  const result = assess({ description });
  expect(result.suggested_priority).toBe(priority);
  expect(result.priority_score).toBeNull();
  if (description === blocked) expect(result.summary).toContain('mắc kẹt «không thể ra ngoài»');
  if (description.includes('xuyên') || !priority) expect(result.questions.length).toBeGreaterThan(0);
});
it('drops fabricated evidence and negated signs', () => {
  expect(
    validatedFacts(
      {
        facts: [
          { concept: 'SEVERE_BLEEDING', quote: 'mất máu nhiều' },
          { concept: 'TRAPPED', quote: 'bị kẹt' },
        ],
      },
      { description: 'không ai bị kẹt' },
    ),
  ).toEqual([]);
});
it('uses the more urgent of keyword and model tiers in either direction', () => {
  const description = 'Tôi thở rất vất vả, cần sơ tán';
  expect(classifyByKeywords({ description }).priority).toBe('P3');
  expect(assess({ description }, [{ concept: 'BREATHING_DIFFICULTY', quote: 'thở rất vất vả' }]).suggested_priority).toBe('P1');
  expect(
    assess({ description: 'Bị súng bắn vào chân' }, [
      { concept: 'PENETRATING_INJURY', attribute: 'LIMB', quote: 'súng bắn vào chân' },
    ]).suggested_priority,
  ).toBe('P1');
});
it('prioritises exhausted water with no access', () => {
  const input = { description: 'Đã hết nước uống. Cả xã bị cô lập.', needs_relief_supplies: true };
  expect(assess(input).suggested_priority).toBe('P1');
});
it('distinguishes confirmed live victims and does not use headcounts', () => {
  const trapped = { concept: 'TRAPPED', quote: 'không thể ra ngoài', attribute: 'LIVE' };
  expect(decide({ children_count: 10, people_affected: 99 }, [trapped]).winner?.tier).toBe('P2');
  expect(decide({}, [trapped, { concept: 'FIRE_SMOKE', quote: 'cháy nhà' }]).winner?.tier).toBe('P1');
});
it('retains the independent keyword tier after provider failure', () => {
  expect(
    assessFastTrack({
      status: 'SUBMITTED',
      reviewLane: 'NORMAL',
      peopleAffected: 2,
      ruleAdvisory: ruleAdvisory({ description: blocked }),
      aiAdvisory: null,
    }).suggested_priority,
  ).toBe('P2');
});

it('requires evidence of access and rejects provider priority fields', () => {
  const input = { description: 'Nước đã cạn', needs_relief_supplies: true };
  const item = {
    concept: 'WATER',
    attribute: 'DEPLETED',
    quote: input.description,
    access: 'ISOLATED',
    access_quote: 'mất đường vào',
  };
  const facts = validatedFacts({ facts: [item] }, input)!;
  expect(decide(input, facts).winner?.tier).toBe('P2');
  // A model-declared priority is information only and is ignored.
  expect(validatedFacts({ facts: [item], suggested_priority: 'P1' }, input)).toEqual(facts);
});
it('never uses a declaration by itself to enable the shortcut', () => {
  const rule = ruleAdvisory({ reporterDeclaredDanger: true });
  expect(
    assessFastTrack({ status: 'SUBMITTED', reviewLane: 'NORMAL', peopleAffected: 1, ruleAdvisory: rule, aiAdvisory: null }),
  ).toMatchObject({ suggested_priority: 'P2', eligible: false });
});
it.each([
  ['WATER', 'UNDER_24H', 'NORMAL', 'P2'],
  ['MEDICINE', 'DEPLETED', 'DISRUPTED', 'P1'],
  ['INFANT_FOOD', 'DEPLETED', 'ISOLATED', 'P1'],
  ['FOOD', 'DEPLETED', 'ISOLATED', 'P2'],
  ['FOOD', 'SHORT', 'NORMAL', 'P3'],
  ['SHELTER', 'SHORT', 'NORMAL', 'P3'],
  ['HYGIENE', 'SHORT', 'NORMAL', 'P4'],
  ['HOUSEHOLD', 'SHORT', 'NORMAL', 'P4'],
  ['WATER', 'RESERVE', 'NORMAL', 'P4'],
])('maps %s %s with %s access', (concept, attribute, access, priority) => {
  expect(decide({ needs_relief_supplies: true }, [{ concept, attribute, access, quote: 'hàng cứu trợ' }]).winner?.tier).toBe(
    priority,
  );
});

it('keeps the medical review blocker when the provider did not confirm a keyword P1', () => {
  const description = 'Có người khó thở';
  const result = assess({ description }, []);
  const aiAdvisory = aiPriorityAdvisory({ status: 'COMPLETED', extracted_json: result });
  const shortcut = assessFastTrack({
    status: 'SUBMITTED', reviewLane: 'NORMAL', peopleAffected: 1, ruleAdvisory: ruleAdvisory({ description }), aiAdvisory,
  });
  expect(shortcut.suggested_priority).toBe('P1');
  expect(shortcut.blockers).toContain('URGENT_MEDICAL_REVIEW');
});

describe('Gemini response schema budget', () => {
  it('keeps one enum and a short array so Gemini does not reject it with "too many states"', () => {
    const items = responseSchema.properties.facts.items.properties;
    expect(responseSchema.properties.facts.maxItems).toBeLessThanOrEqual(12);
    expect(Object.entries(items).filter(([, v]) => (v as { enum?: string[] }).enum).map(([k]) => k)).toEqual(['concept']);
  });
});

describe('safety phrases, courtesy words and address masking never hide a danger', () => {
  const run = (description: string) => assess(caseFor({ description, needsRescue: true }));

  it.each([
    'Bố tôi chảy máu rất nhiều. Hàng xóm đã an toàn',
    'Bố tôi chảy máu rất nhiều. Vợ tôi đã an toàn',
    'Còn 3 người kẹt trên mái, đã được cứu 2 người',
    'Bố tôi chảy máu nhiều, không cần lương thực nữa',
    'Cảm ơn mọi người, thuyền lật có người chìm',
    'Cho tôi hỏi khi nào đội cứu hộ tới, bố tôi bất tỉnh',
    'Số nhà 5 ngõ 3 mẹ tôi bất tỉnh cần cấp cứu gấp',
    'Mọi người đã an toàn. Giờ bố tôi khó thở',
  ])('rates "%s" as P1', (description) => {
    expect(run(description).suggested_priority).toBe('P1');
  });

  it('keeps P1 when the model quotes the bleeding correctly', () => {
    const description = 'Bố tôi chảy máu rất nhiều. Hàng xóm đã an toàn';
    const result = assess(caseFor({ description, needsRescue: true }), [
      { concept: 'SEVERE_BLEEDING', quote: 'chảy máu rất nhiều' }, { concept: 'PEOPLE_SAFE', quote: 'Hàng xóm đã an toàn' },
    ]);
    expect(result.suggested_priority).toBe('P1');
    expect(result.model_priority).toBe('P1');
    expect(result.questions).toContain('Ai đã an toàn, còn ai đang gặp nguy hiểm không?');
  });

  it.each(['Vợ tôi an toàn rồi nhưng con tôi còn kẹt', 'Đã an toàn rồi, nhưng nước lại đang lên nhanh',
    'Cảm ơn mọi người, mẹ tôi méo miệng', 'Cho tôi hỏi, mẹ tôi hơi đau ngực, vã mồ hôi'])('never rates "%s" as P4', (description) => {
    expect(run(description).suggested_priority).not.toBe('P4');
  });

  it.each(['Mọi người đã an toàn, không cần cứu hộ nữa', 'Lúc nãy bị kẹt, giờ đã được cứu ra an toàn',
    'Em muốn hỏi cách đăng ký làm tình nguyện viên hỗ trợ sau lũ.'])('still rates "%s" as P4', (description) => {
    expect(run(description).suggested_priority).toBe('P4');
  });
});
