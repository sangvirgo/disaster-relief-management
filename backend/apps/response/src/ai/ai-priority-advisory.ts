import { P1_MIN_SCORE, riskAttentionLevel, type RiskAttentionLevel, type AiAssessmentFacts } from './ai-risk';
import type { scoreRelief } from './relief-priority';
import { isAiAdvisoryFresh } from './ai-advisory-input';

const advisoryStatuses = ['QUEUED', 'PROCESSING', 'COMPLETED', 'SKIPPED', 'FAILED', 'STALE'] as const;
type AdvisoryStatus = (typeof advisoryStatuses)[number] | 'UNKNOWN';

export interface AiPriorityAdvisory {
  status: AdvisoryStatus;
  suggested_priority: 'P1' | 'P2' | 'P3' | 'P4' | null;
  score: number | null;
  level: RiskAttentionLevel | null;
  reasons: string[];
  confidence: number | null;
  source: 'GEMINI' | 'DEMO_FIXTURE';
  human_review_required: true;
  review_status: string | null;
  provisional?: true;
  relief?: ReturnType<typeof scoreRelief>;
}

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function currentAiAdvisory(value: Record<string, unknown> | undefined, facts: AiAssessmentFacts, workCycle: number): Record<string, unknown> | null {
  if (!value) return null;
  if (isAiAdvisoryFresh(value, facts, workCycle)) return currentBands(value);
  return { ...value, status: 'STALE', extracted_json: null, risk_score: null, reason_codes: [] };
}

export function aiPriorityAdvisory(value: unknown): AiPriorityAdvisory | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const advisory = asObject(value);
  const extracted = asObject(advisory.extracted_json);
  const rawStatus = advisory.status;
  const status: AdvisoryStatus = advisoryStatuses.includes(rawStatus as typeof advisoryStatuses[number])
    ? rawStatus as typeof advisoryStatuses[number]
    : 'UNKNOWN';
  const relief = status === 'COMPLETED' && advisory.review_status !== 'REJECTED' && extracted.relief_assessment
    ? extracted.relief_assessment as ReturnType<typeof scoreRelief> : undefined;
  const rawScore = extracted.priority_score;
  const validScore = status === 'COMPLETED' && advisory.review_status !== 'REJECTED' && Number.isInteger(rawScore) && Number(rawScore) >= 0 && Number(rawScore) <= 100;
  const validReasons = Array.isArray(extracted.priority_reasons) && extracted.priority_reasons.length <= 6 &&
    extracted.priority_reasons.every((reason) => typeof reason === 'string' && reason.length > 0 && reason.length <= 160)
    ? extracted.priority_reasons as string[]
    : [];
  const reasons = status === 'COMPLETED' && advisory.review_status !== 'REJECTED' && (validScore || rawScore === null) ? validReasons : [];
  const rawConfidence = extracted.confidence;
  const confidence = validScore && typeof rawConfidence === 'number' && rawConfidence >= 0 && rawConfidence <= 1
    ? rawConfidence
    : null;

  return {
    status,
    ...(relief ? { relief } : {}),
    ...(validScore && asObject(extracted.score_details).provisional === true ? { provisional: true as const } : {}),
    suggested_priority: status === 'COMPLETED' && advisory.review_status !== 'REJECTED' &&
      ['P1', 'P2', 'P3', 'P4'].includes(String(extracted.suggested_priority))
      ? extracted.suggested_priority as 'P1' | 'P2' | 'P3' | 'P4' : null,
    score: validScore ? Number(rawScore) : null,
    level: relief ? relief.level : validScore ? riskAttentionLevel(Number(rawScore)) : null,
    reasons,
    confidence,
    source: typeof advisory.model === 'string' && advisory.model.startsWith('demo-fixture:')
      ? 'DEMO_FIXTURE'
      : 'GEMINI',
    human_review_required: true,
    review_status: typeof advisory.review_status === 'string' ? advisory.review_status : null,
  };
}

// Adapt historical advice only for display and review. Never rewrite the stored decision.
function currentBands(value: Record<string, unknown>): Record<string, unknown> {
  const extracted = asObject(value.extracted_json);
  if (extracted.relief_assessment) return value;
  const score = extracted.priority_score;
  if (extracted.suggested_priority !== 'P1' || typeof score !== 'number' || !Number.isInteger(score)
      || score < 70 || score >= P1_MIN_SCORE) return value;
  const details = asObject(extracted.score_details);
  const critical = asObject(details.breakdown).threat === 35;
  const adjusted = critical ? P1_MIN_SCORE : score;
  return { ...value, extracted_json: {
    ...extracted, priority_score: adjusted, suggested_priority: critical ? 'P1' : 'P2',
    ...(extracted.score_details ? { score_details: { ...details, score: adjusted } } : {}),
  } };
}
