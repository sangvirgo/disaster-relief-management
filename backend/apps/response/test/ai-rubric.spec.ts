import { aiPriorityAdvisory } from '../src/ai/ai-priority-advisory';
import { assessFastTrack, ruleAdvisory } from '../src/operations/request-operations.fast-track';
import { gradeRubric } from '../src/ai/ai-rubric';

const empty = { context: 'PERSON', person_evidence: 'mọi người mắc kẹt', severity: 'UNKNOWN', exposure: 'UNKNOWN', coping_loss: 'UNKNOWN', trend: 'UNKNOWN', forecast: 'UNKNOWN' };
const sos = { description: 'Nước dâng, lối ra đã ngập, mọi người mắc kẹt trên gác.', people_affected: 12, children_count: 3, elderly_count: 2 };
const flood = { ...empty, severity: '100', exposure: '100', coping_loss: '100', trend: '50' };
const forecast = { stale: false, period: 'next_24_hours', alerts: [{ code: 'HEAVY_RAIN', level: 'WARNING' }] };

describe('SOS rubric', () => {
  it('keeps unknowns distinct from zero and marks demographic scores as provisional and never grades weather alone', () => {
    expect(gradeRubric(empty, { sos: {} })).toMatchObject({ score: null, breakdown: { vulnerable: null, scale: null } });
    expect(gradeRubric({ ...empty, forecast: 'HEAVY_RAIN' }, { sos: { description: 'Cần giúp' }, weather: forecast })?.score).toBeNull();
    expect(gradeRubric(flood, { sos: { ...sos, description: ' ' } })).toMatchObject({ score: 20, provisional: true });
    expect(gradeRubric(empty, { sos: { description: 'Hết gạo', children_count: 0, elderly_count: 0 } }))
      .toMatchObject({ score: null, breakdown: { severity: null, vulnerable: 0 } });
  });
  it.each([[0,0,0],[0,1,3.75],[2,0,7.5],[1,2,11.25],[3,1,15],[5,4,15]])('scores %i children and %i elderly by count', (children_count, elderly_count, expected) => {
    expect(gradeRubric(flood, { sos: { ...sos, children_count, elderly_count } })?.breakdown.vulnerable).toBe(expected);
  });
  it('uses a lower bound if only one subgroup is known', () => {
    expect(gradeRubric(flood, { sos: { ...sos, children_count: null } })).toMatchObject({ partial_counts: true, breakdown: { vulnerable: 7.5 } });
  });
  it('only allows relevant alert levels from a fresh 24-hour forecast', () => {
    const storm = { ...flood, forecast: 'HEAVY_RAIN' };
    expect(gradeRubric(storm, { sos, weather: forecast })?.score).toBe(96);
    expect(gradeRubric(storm, { sos, weather: null })?.score).toBe(93);
    expect(gradeRubric(storm, { sos, weather: { ...forecast, stale: true } })?.score).toBe(93);
    expect(gradeRubric(storm, { sos, weather: { ...forecast, alerts: [] } })).toBeNull();
    expect(gradeRubric({ ...storm, forecast: 'STRONG_WIND' }, { sos, weather: forecast })).toBeNull();
    expect(gradeRubric({ ...storm, trend: '100' }, { sos, weather: forecast })?.score).toBe(100);
  });
  it('keeps a single life threat in P1 and bounds a fully supported score', () => {
    expect(gradeRubric({ ...empty, person_evidence: 'người bất tỉnh', severity: '100', exposure: '100' }, { sos: { description: 'Một người bất tỉnh', people_affected: 1 } }))
      .toMatchObject({ score: 76, subtotal: 51.25 });
    expect(gradeRubric({ ...flood, trend: '100', forecast: 'HEAVY_RAIN' }, { sos: { ...sos, people_affected: 21 }, weather: forecast })?.score).toBe(100);
  });
  it('rejects missing and out-of-band choices', () => {
    for (const bad of [null, {}, { ...empty, severity: 0 }, { ...flood, coping_loss: '17' }]) expect(gradeRubric(bad, { sos })).toBeNull();
  });
});

it('shows a provisional P3 without granting fast-track eligibility, preserving the danger floor', () => {
  const grade = gradeRubric(empty, { sos: { ...sos, description: '' } });
  const aiAdvisory = aiPriorityAdvisory({ status: 'COMPLETED', extracted_json: {
    priority_score: grade?.score, suggested_priority: 'P3', score_details: grade,
  } });
  expect(aiAdvisory).toMatchObject({ score: null, suggested_priority: 'P3', provisional: true });
  for (const declaredDanger of [false, true]) {
    const assessment = assessFastTrack({ status: 'SUBMITTED', reviewLane: 'NORMAL', peopleAffected: 12, declaredDanger,
      ruleAdvisory: ruleAdvisory({ peopleAffected: 12, childrenCount: 3, elderlyCount: 2, needsRescue: true }), aiAdvisory });
    expect(assessment).toMatchObject({ eligible: false, suggestion_confidence: 'LOW',
      suggested_priority: declaredDanger ? 'P2' : null, blockers: ['INSUFFICIENT_DATA'] });
  }
});

it('uses the direct life threat floor only for maximal severity AND immediate exposure', () => {
  expect(gradeRubric({ ...flood, exposure: '50', coping_loss: '50' }, { sos }))
    .toMatchObject({ subtotal: 75, score: 75 });
  expect(gradeRubric({ ...flood, trend: '0', coping_loss: '0' }, { sos }))
    .toMatchObject({ subtotal: 70, score: 76 });
});

it('separates uncertainty, safe evacuation and exposure for the same incident', () => {
  const input = { sos: { description: 'Khu vực mất ổn định, tôi cần hỗ trợ', people_affected: 1 }, weather: forecast };
  const hazard = { ...empty, person_evidence: 'tôi cần hỗ trợ', severity: '100', forecast: 'HEAVY_RAIN' };
  expect(gradeRubric(hazard, input)).toMatchObject({ provisional: true, score: 43 });
  expect(gradeRubric({ ...hazard, exposure: '75', coping_loss: '50' }, input))
    .toMatchObject({ provisional: false, score: 65 });
  expect(gradeRubric({ ...hazard, exposure: '0', severity: '0', coping_loss: '0' }, input))
    .toMatchObject({ provisional: false, score: 1, breakdown: { escalation: 0 } });
});

it('keeps weighted scoring monotone and bounded across all known combinations', () => {
  const steps = ['0','25','50','75','100'];
  for (const severity of steps) for (const exposure of steps) for (const coping_loss of steps) {
    const scores = steps.map(trend => gradeRubric({ ...empty, severity, exposure, coping_loss, trend }, { sos })!.score!);
    expect(scores.every((x, i) => Number.isInteger(x) && x <= 100 && x >= (scores[i-1] ?? 0))).toBe(true);
  }
});

it('does not infer presence or lost mobility from environmental damage', () => {
  const hazard = { ...flood, context: 'SITE_ONLY', forecast: 'HEAVY_RAIN', trend: 'UNKNOWN' };
  expect(gradeRubric({ ...empty, context: 'SITE_ONLY' }, { sos })).toBeNull();
  const grade = gradeRubric(hazard, { sos: { description: 'Khu vực nguy hiểm', people_affected: 1 }, weather: forecast });
  expect(grade).toMatchObject({ score: 61, provisional: true, breakdown: { exposure: null, coping_loss: null } });
  expect(gradeRubric({ ...hazard, context: 'SAFE' }, { sos, weather: forecast })).toBeNull();
  expect(gradeRubric({ ...hazard, context: 'IMMEDIATE', exposure: '0' }, { sos, weather: forecast })).toBeNull();
  expect(gradeRubric({ ...empty, context: 'SAFE' }, { sos, weather: forecast })?.breakdown.escalation).toBe(0);
  expect(gradeRubric({ ...empty, context: 'IMMEDIATE' }, { sos: { description: 'Có người bất tỉnh' } })?.score).toBe(76);
});

describe('verification under uncertain exposure', () => {
  const site = { ...empty, context: 'SITE_ONLY', severity: '75', forecast: 'HEAVY_RAIN' };
  const input = { sos: { description: 'Kết cấu không ổn định', people_affected: 1 }, weather: forecast };
  const evaluate = (rule: ReturnType<typeof ruleAdvisory>, overrides = {}) => {
    const grade = gradeRubric(site, input)!;
    const aiAdvisory = aiPriorityAdvisory({ status: 'COMPLETED',
      extracted_json: { priority_score: grade.score, suggested_priority: 'P2', score_details: grade }, ...overrides });
    return assessFastTrack({ status: 'SUBMITTED', reviewLane: 'NORMAL', peopleAffected: 1, ruleAdvisory: rule, aiAdvisory });
  };
  it('raises verification priority without making up exposure, doubling evidence or enabling fast-track', () => {
    expect(gradeRubric(site, input)).toMatchObject({ score: 49, verification: 48.75, subtotal: 35, provisional: true,
      breakdown: { exposure: null, coping_loss: null } });
    for (const rule of [ruleAdvisory({}), ruleAdvisory({ description: 'Cần sơ tán' })]) {
      expect(evaluate(rule)).toMatchObject({ suggested_priority: 'P2', eligible: false, suggestion_confidence: 'LOW',
        suggested_priority_basis: 'INCOMPLETE_INFO', blockers: ['INSUFFICIENT_DATA'] });
    }
    expect(evaluate(ruleAdvisory({ description: 'Nhà sập, có người mắc kẹt' })).suggested_priority).toBe('P1');
    expect(evaluate(ruleAdvisory({}), { status: 'STALE' }).suggested_priority).toBeNull();
    expect(evaluate(ruleAdvisory({}), { review_status: 'REJECTED' }).suggested_priority).toBeNull();
  });
  it('uses the stronger signal once and never treats a forecast as proof of personal danger', () => {
    expect(gradeRubric({ ...site, trend: '75' }, input)?.score).toBe(49);
    expect(gradeRubric({ ...site, trend: '100' }, input)?.score).toBe(53);
    expect(gradeRubric(site, { ...input, weather: { ...forecast, stale: true } })?.score).toBe(38);
    expect(gradeRubric({ ...site, forecast: 'NONE' }, input)?.score).toBe(38);
    expect(gradeRubric(site, { ...input, weather: { ...forecast, alerts: [{ code: 'HEAVY_RAIN', level: 'WATCH' }] } })?.score).toBe(45);
    expect(gradeRubric({ ...site, severity: '25' }, input))
      .toMatchObject({ forecast: 75, applicableForecast: 25, verification: 16.25, score: 16 });
    expect(gradeRubric({ ...site, severity: '25', trend: '100' }, input)?.breakdown.escalation).toBe(15);
    expect(gradeRubric({ ...site, severity: '50' }, input)).toMatchObject({
      verification: 32.5, upper: 45, score: 45, borderline: true, provisional: true,
    });
    expect(gradeRubric({ ...site, severity: '50', forecast: 'NONE', trend: '25' }, input))
      .toMatchObject({ score: 29, upper: null, borderline: false });
    expect(gradeRubric({ ...site, severity: '25', trend: '100' }, input)?.score).toBeLessThan(45);
    expect(gradeRubric({ ...site, severity: '50', forecast: 'UNKNOWN' }, input)?.score).toBe(25);
    expect(gradeRubric({ ...site, severity: '100', trend: 'UNKNOWN', forecast: 'UNKNOWN' }, input)?.score).toBe(50);
    expect(gradeRubric({ ...site, severity: '75', trend: '75', forecast: 'UNKNOWN' }, input)?.score).toBe(49);
    expect(gradeRubric({ ...site, severity: '100', trend: '100' }, { ...input, sos })?.score).toBeLessThan(76);
    expect(gradeRubric({ ...site, severity: '0', context: 'SAFE' }, input)?.score).toBe(1);
    expect(gradeRubric({ ...site, context: 'PERSON', person_evidence: 'tôi cần hỗ trợ', exposure: '75', coping_loss: '50' }, { ...input, sos: { ...input.sos, description: 'Tôi cần hỗ trợ' } }))
      .toMatchObject({ verification: null, score: 58, provisional: false });
  });
});

it('does not manufacture two 100% ratings from an inconsistent context label', () => {
  const claim = { context: 'IMMEDIATE', person_evidence: 'Tôi còn đi lại được', severity: '75', exposure: '75', coping_loss: '50', trend: '50', forecast: 'HEAVY_RAIN' };
  const input = { sos: { description: 'Tôi còn đi lại được, cần hỗ trợ', people_affected: 1 }, weather: forecast };
  const grade = gradeRubric(claim, input);
  expect(grade).toMatchObject({ score: 58, provisional: true, conflictingUrgency: true,
    breakdown: { severity: 22.5, exposure: 15 } });
  expect(gradeRubric({ ...claim, severity: '25', exposure: '25' }, input)).toBeNull();
  expect(gradeRubric({ ...claim, exposure: '100', severity: '100' }, input))
    .toMatchObject({ score: 76, provisional: false, conflictingUrgency: false });
});

it('keeps a high provisional total visible but never treats it as a confirmed medical override', () => {
  const grade = gradeRubric({ ...flood, context: 'IMMEDIATE', severity: '75', exposure: '75', trend: '100' }, { sos });
  expect(grade).toMatchObject({ provisional: true, score: 88 });
  const aiAdvisory = aiPriorityAdvisory({ status: 'COMPLETED', extracted_json: {
    priority_score: grade?.score, suggested_priority: 'P1', score_details: grade,
  } });
  const result = assessFastTrack({ status: 'SUBMITTED', reviewLane: 'NORMAL', peopleAffected: 12,
    ruleAdvisory: ruleAdvisory({ description: 'Có người khó thở' }), aiAdvisory });
  expect(result).toMatchObject({ eligible: false, suggested_priority: 'P1', suggestion_confidence: 'NORMAL' });
  expect(result.blockers).toContain('URGENT_MEDICAL_REVIEW');
});

it('replays the ungrounded PERSON output for minor, stable damage with a weather alert', () => {
  const reported = { description: 'Một tấm biển nhỏ trầy sơn, vẫn gắn chắc.', people_affected: 1 };
  const model = { ...empty, severity: '25', exposure: '25', coping_loss: '25', trend: '0', forecast: 'HEAVY_RAIN' };
  for (const person_evidence of ['', '1', 'người', 'có một người ở đây']) {
    expect(gradeRubric({ ...model, person_evidence }, { sos: reported, weather: forecast }))
      .toMatchObject({ context: 'SITE_ONLY', score: 16, provisional: true, breakdown: { exposure: null, coping_loss: null } });
  }
});
