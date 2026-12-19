import { aiPriorityAdvisory } from '../src/ai/ai-priority-advisory';
import { assessFastTrack, ruleAdvisory } from '../src/operations/request-operations.fast-track';
import { gradeRubric } from '../src/ai/ai-rubric';

const empty = { threat: 'UNKNOWN', escape: 'UNKNOWN', trend: 'UNKNOWN', weather: 'UNKNOWN', supplies: 'UNKNOWN' };
const sos = { description: 'Nước dâng, lối ra đã ngập, mọi người mắc kẹt trên gác.', people_affected: 12, children_count: 3, elderly_count: 2 };
const flood = { ...empty, threat: '35', escape: '20', trend: '5' };
const forecast = { stale: false, period: 'next_24_hours', alerts: [{ level: 'WARNING' }] };

describe('SOS rubric', () => {
  it('keeps unknowns distinct from zero and marks demographic scores as provisional and never grades weather alone', () => {
    expect(gradeRubric(empty, { sos: {} })).toMatchObject({ score: null, breakdown: { vulnerable: null, scale: null } });
    expect(gradeRubric({ ...empty, weather: '5' }, { sos: { description: 'Cần giúp' }, weather: forecast })?.score).toBeNull();
    expect(gradeRubric(flood, { sos: { ...sos, description: ' ' } })).toMatchObject({ score: 23, provisional: true });
    expect(gradeRubric({ ...empty, supplies: '5' }, { sos: { description: 'Hết gạo', children_count: 0, elderly_count: 0 } }))
      .toMatchObject({ score: 5, breakdown: { threat: null, vulnerable: 0 } });
  });
  it.each([[0,0,0],[0,1,5],[2,0,10],[1,2,10],[3,1,15],[5,4,15]])('scores %i children and %i elderly by count', (children_count, elderly_count, expected) => {
    expect(gradeRubric(flood, { sos: { ...sos, children_count, elderly_count } })?.breakdown.vulnerable).toBe(expected);
  });
  it('uses a lower bound if only one subgroup is known', () => {
    expect(gradeRubric(flood, { sos: { ...sos, children_count: null } })).toMatchObject({ partial_counts: true, breakdown: { vulnerable: 10 } });
  });
  it('only allows relevant alert levels from a fresh 24-hour forecast', () => {
    const storm = { ...flood, weather: '5' };
    expect(gradeRubric(storm, { sos, weather: forecast })?.score).toBe(88);
    expect(gradeRubric(storm, { sos, weather: null })?.score).toBe(83);
    expect(gradeRubric(storm, { sos, weather: { ...forecast, stale: true } })?.score).toBe(83);
    expect(gradeRubric(storm, { sos, weather: { ...forecast, alerts: [] } })).toBeNull();
    expect(gradeRubric({ ...storm, weather: '2' }, { sos, weather: { ...forecast, alerts: [{ level: 'WATCH' }] } })?.score).toBe(85);
  });
  it('keeps a single life threat in P1 and bounds a fully supported score', () => {
    expect(gradeRubric({ ...empty, threat: '35' }, { sos: { description: 'Một người bất tỉnh', people_affected: 1 } }))
      .toMatchObject({ score: 76, subtotal: 37 });
    expect(gradeRubric({ ...flood, trend: '10', weather: '5', supplies: '5' }, { sos: { ...sos, people_affected: 21 }, weather: forecast })?.score).toBe(100);
  });
  it('rejects missing and out-of-band choices', () => {
    for (const bad of [null, {}, { ...empty, threat: 0 }, { ...flood, escape: '17' }]) expect(gradeRubric(bad, { sos })).toBeNull();
  });
});

it('shows a provisional P3 without granting fast-track eligibility, preserving the danger floor', () => {
  const grade = gradeRubric(empty, { sos: { ...sos, description: '' } });
  const aiAdvisory = aiPriorityAdvisory({ status: 'COMPLETED', extracted_json: {
    priority_score: grade?.score, suggested_priority: 'P3', score_details: grade,
  } });
  expect(aiAdvisory).toMatchObject({ score: 23, suggested_priority: 'P3', provisional: true });
  for (const declaredDanger of [false, true]) {
    const assessment = assessFastTrack({ status: 'SUBMITTED', reviewLane: 'NORMAL', peopleAffected: 12, declaredDanger,
      ruleAdvisory: ruleAdvisory({ peopleAffected: 12, childrenCount: 3, elderlyCount: 2, needsRescue: true }), aiAdvisory });
    expect(assessment).toMatchObject({ eligible: false, suggestion_confidence: 'LOW',
      suggested_priority: declaredDanger ? 'P2' : 'P3', blockers: ['INSUFFICIENT_DATA'] });
  }
});

it('keeps 75 as P2 unless a direct threat raises it to the P1 floor', () => {
  const group = { ...sos, people_affected: 21 };
  expect(gradeRubric({ ...flood, threat: '30', trend: 'UNKNOWN' }, { sos: group }))
    .toMatchObject({ subtotal: 75, score: 75 });
  expect(gradeRubric({ ...flood, trend: '5' }, { sos: { ...group, children_count: 1, elderly_count: 0 } }))
    .toMatchObject({ subtotal: 75, score: 76 });
});
