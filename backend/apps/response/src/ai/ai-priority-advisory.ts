import { levels } from './tiered-v2';
import { type RiskAttentionLevel, type AiAssessmentFacts } from './ai-risk';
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
  insufficient?: boolean;
  model_confirmed_critical?: boolean;
  relief?: ReturnType<typeof scoreRelief>;
}

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function currentAiAdvisory(value: Record<string, unknown> | undefined, facts: AiAssessmentFacts, workCycle: number): Record<string, unknown> | null {
  if (!value) return null;
  if (isAiAdvisoryFresh(value, facts, workCycle)) return value;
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
  const usable = status === 'COMPLETED' && advisory.review_status !== 'REJECTED';
  const priority = usable && ['P1','P2','P3','P4'].includes(String(extracted.suggested_priority))
    ? extracted.suggested_priority as keyof typeof levels : null;
  const validReasons = Array.isArray(extracted.priority_reasons) && extracted.priority_reasons.length <= 6 &&
    extracted.priority_reasons.every((reason) => typeof reason === 'string' && reason.length > 0 && reason.length <= 2000)
    ? extracted.priority_reasons as string[]
    : [];
  const reasons = usable ? validReasons : [];
  const rawConfidence = extracted.confidence;
  const confidence = priority && typeof rawConfidence === 'number' && rawConfidence >= 0 && rawConfidence <= 1
    ? rawConfidence
    : null;

  return {
    status,
    ...(usable && extracted.policy_version === 'tiered-v2' ? { model_confirmed_critical: extracted.model_priority === 'P1' } : {}),
    ...(usable && typeof extracted.insufficient === 'boolean' ? { insufficient: extracted.insufficient } : {}),
    ...(relief ? { relief } : {}),
    ...(usable && asObject(extracted.score_details).provisional === true ? { provisional: true as const } : {}),
    suggested_priority: priority,
    score: null,
    level: priority ? levels[priority] : null,
    reasons,
    confidence,
    source: typeof advisory.model === 'string' && advisory.model.startsWith('demo-fixture:')
      ? 'DEMO_FIXTURE'
      : 'GEMINI',
    human_review_required: true,
    review_status: typeof advisory.review_status === 'string' ? advisory.review_status : null,
  };
}
