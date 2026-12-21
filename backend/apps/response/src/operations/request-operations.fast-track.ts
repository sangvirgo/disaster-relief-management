import { duplicateSimilaritySql } from './duplicate-similarity';
import type { EntityManager } from 'typeorm';
import type { Grant } from '@c48/identity-contracts/permissions';
import { requestScopeFilter } from '../requests/request-scope';
import { assess, caseFor, levels as attention, TRIAGE_POLICY_VERSION } from '../ai/tiered-v2';
import type { RiskAttentionLevel, RiskFacts } from '../ai/ai-risk';
import type { scoreRelief } from '../ai/relief-priority';
import type { AiPriorityAdvisory } from '../ai/ai-priority-advisory';

export type FastTrackBlocker =
  | 'STATE_NOT_FAST_TRACKABLE'
  | 'REVIEW_LANE'
  | 'INSUFFICIENT_DATA'
  | 'URGENT_MEDICAL_REVIEW'
  | 'PENDING_SUPPLEMENT'
  | 'POSSIBLE_DUPLICATE';

export interface RuleAdvisory extends Record<string, unknown> {
  outcome: 'INSUFFICIENT_DATA' | 'SUGGESTION';
  score: number | null;
  level: RiskAttentionLevel | null;
  reason_codes: string[];
  source: 'BACKEND_RULES';
  rules_version: string;
  relief?: ReturnType<typeof scoreRelief>;
}

export interface FastTrackAssessment {
  eligible: boolean;
  blockers: FastTrackBlocker[];
  suggested_priority: 'P1' | 'P2' | 'P3' | 'P4' | null;
  /** LOW = no scoring signal; shown as a provisional flag the coordinator must review. */
  suggestion_confidence: 'NORMAL' | 'LOW';
  suggested_priority_basis: 'COMPLETE' | 'INCOMPLETE_INFO';
  sources: Array<'BACKEND_RULES' | 'AI'>;
  reason_codes: string[];
}

export interface FastTrackInput {
  status: string;
  reviewLane: string;
  peopleAffected: number | null;
  declaredDanger?: boolean;
  ruleAdvisory: RuleAdvisory;
  aiAdvisory: AiPriorityAdvisory | null;
  pendingSupplement?: boolean;
  possibleDuplicate?: boolean;
}

const levelPriority: Record<RiskAttentionLevel, 'P1' | 'P2' | 'P3' | 'P4'> = {
  CRITICAL: 'P1', HIGH: 'P2', ELEVATED: 'P3', STANDARD: 'P4',
};

export function ruleAdvisory(facts: RiskFacts): RuleAdvisory {
  const result = assess(caseFor(facts));
  const priority = result.suggested_priority;
  const trapped = result.keyword_hits.some(f => f.concept === 'TRAPPED_LIVE');
  const narrative = (facts.description ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ','d');
  return {
    insufficient: result.insufficient,
    outcome: priority ? 'SUGGESTION' : 'INSUFFICIENT_DATA',
    score: null, level: priority ? attention[priority] : null,
    reason_codes: [
      ...(trapped && /no tung|do nat/u.test(narrative) ? ['CATASTROPHIC_TRAPPING'] : []),
      ...(trapped && /khoi|chay/u.test(narrative) ? ['FIRE_SMOKE_ENTRAPMENT'] : []),
      ...(facts.reporterDeclaredDanger ? ['DECLARED_LIFE_DANGER'] : []),
      ...(result.keyword_facts.some(f => ['UNRESPONSIVE','BREATHING_DIFFICULTY'].includes(f.concept))
        || /cap cuu/u.test(narrative) ? ['URGENT_MEDICAL_REVIEW_REQUIRED'] : []),
    ],
    reasons: result.priority_reasons, questions: result.questions, rule_source: result.source,
    source: 'BACKEND_RULES', rules_version: TRIAGE_POLICY_VERSION,
  };
}

/**
 * Deterministic, explainable suggestion. The rules engine is the baseline; a current, completed and
 * not-rejected AI advisory can only make the suggestion MORE urgent, never less. The result is a
 * suggestion: a coordinator must still confirm it and remains the decision maker.
 */
export function assessFastTrack(input: FastTrackInput): FastTrackAssessment {
  const blockers: FastTrackBlocker[] = [];
  if (!['SUBMITTED', 'VERIFYING'].includes(input.status)) blockers.push('STATE_NOT_FAST_TRACKABLE');
  if (input.reviewLane !== 'NORMAL') blockers.push('REVIEW_LANE');
  if (input.pendingSupplement) blockers.push('PENDING_SUPPLEMENT');
  if (input.possibleDuplicate) blockers.push('POSSIBLE_DUPLICATE');

  const levels: Array<{ source: 'BACKEND_RULES' | 'AI'; level: RiskAttentionLevel }> = [];
  if (input.ruleAdvisory.level) levels.push({ source: 'BACKEND_RULES', level: input.ruleAdvisory.level });
  const ai = input.aiAdvisory?.provisional ? null : input.aiAdvisory;
  if (ai && ai.status === 'COMPLETED' && ai.review_status !== 'REJECTED' && ai.suggested_priority) {
    const level = (Object.keys(levelPriority) as RiskAttentionLevel[])
      .find((candidate) => levelPriority[candidate] === ai.suggested_priority);
    if (level) levels.push({ source: 'AI', level });
  }
  // A live P1 assessment can open the coordinator-confirmed shortcut. The command
  // still requires the coordinator to record what was checked before verification.
  const aiCritical = ai?.status === 'COMPLETED' && ai.review_status !== 'REJECTED'
    && ai.source === 'GEMINI' && ai.suggested_priority === 'P1' && ai.model_confirmed_critical !== false;
  if (input.ruleAdvisory.reason_codes.includes('URGENT_MEDICAL_REVIEW_REQUIRED') && !aiCritical) blockers.push('URGENT_MEDICAL_REVIEW');
  const incomplete = ai?.insufficient ?? ai?.relief?.insufficient ?? (input.ruleAdvisory.insufficient && !ai?.suggested_priority);
  if (!levels.length || incomplete) blockers.push('INSUFFICIENT_DATA');
  const rank = (level: RiskAttentionLevel) => Number(levelPriority[level].slice(1));
  const best = levels.reduce<typeof levels[number] | null>((current, item) => !current || rank(item.level) < rank(current.level) ? item : current, null);
  const urgent = Boolean(input.declaredDanger) || input.ruleAdvisory.reason_codes.includes('URGENT_MEDICAL_REVIEW_REQUIRED');
  const base = best ? levelPriority[best.level] : null;
  // A provisional signal may raise verification urgency, never authorize a shortcut.
  const pending = input.aiAdvisory;
  const review = pending?.provisional && pending.status === 'COMPLETED' && pending.review_status !== 'REJECTED'
    ? pending.suggested_priority : null;
  const needsVerification = (review === 'P1' || review === 'P2') && Number(review.slice(1)) < Number(base?.slice(1) ?? 5);
  if (needsVerification && !blockers.includes('INSUFFICIENT_DATA')) blockers.push('INSUFFICIENT_DATA');
  const suggested = needsVerification ? review : urgent && Number(base?.slice(1) ?? 5) > 2 ? 'P2' : base;
  return {
    eligible: blockers.length === 0,
    blockers,
    suggested_priority: suggested,
    suggestion_confidence: best && !needsVerification ? 'NORMAL' : 'LOW',
    suggested_priority_basis: !best || needsVerification || input.peopleAffected == null ? 'INCOMPLETE_INFO' : 'COMPLETE',
    sources: [...levels.map(item => item.source), ...(needsVerification ? ['AI' as const] : [])],
    reason_codes: input.ruleAdvisory.reason_codes,
  };
}

/** Nearby in-scope open reports of the same incident type; a coordinator must compare these. */
export async function hasPossibleDuplicate(manager: Pick<EntityManager, 'query'>, requestId: string, grants: readonly Grant[]): Promise<boolean> {
  const values: unknown[] = [requestId];
  const candidateScope = requestScopeFilter(grants, 'REQUEST_VERIFY', values, 'candidate');
  const rows = await manager.query(
    `SELECT 1
       FROM assistance_request target JOIN request_subject ts ON ts.request_id=target.id
       JOIN assistance_request candidate ON candidate.id<>target.id
       JOIN request_subject cs ON cs.request_id=candidate.id
      WHERE target.id=$1 AND ${candidateScope}
        AND candidate.status NOT IN ('DUPLICATE','REJECTED','CANCELLED','CLOSED','RESOLVED')
        AND candidate.incident_category_code=target.incident_category_code
          AND ${duplicateSimilaritySql}
        AND candidate.received_at BETWEEN target.received_at-interval '24 hours' AND target.received_at+interval '24 hours'
        AND ST_DWithin(ts.location,cs.location,1000)
      LIMIT 1`, values,
  ) as unknown[];
  return rows.length > 0;
}
