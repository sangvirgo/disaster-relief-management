import { duplicateSimilaritySql } from './duplicate-similarity';
import type { EntityManager } from 'typeorm';
import type { Grant } from '@c48/identity-contracts/permissions';
import { requestScopeFilter } from '../requests/request-scope';
import { riskAttentionLevel, scoreRequestRisk } from '../ai/ai-risk';
import type { RiskAttentionLevel, RiskFacts } from '../ai/ai-risk';
import { isRelief, reliefInput, reliefRules, scoreRelief } from '../ai/relief-priority';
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
  if (isRelief(facts)) {
    const input = reliefInput(facts);
    const relief = scoreRelief(reliefRules(input), input);
    return {
      outcome: relief.priority ? 'SUGGESTION' : 'INSUFFICIENT_DATA',
      score: relief.score, level: relief.level, relief, reason_codes: [], source: 'BACKEND_RULES', rules_version: 'relief-v1',
    };
  }
  const risk = scoreRequestRisk(facts);
  return {
    outcome: risk.score === null ? 'INSUFFICIENT_DATA' : 'SUGGESTION',
    score: risk.score,
    level: riskAttentionLevel(risk.score),
    reason_codes: risk.reasonCodes,
    source: 'BACKEND_RULES',
    rules_version: 'v3',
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

  if (input.ruleAdvisory.relief) {
    const merged = input.aiAdvisory?.relief;
    const relief = merged ?? input.ruleAdvisory.relief;
    if (relief.insufficient) blockers.push('INSUFFICIENT_DATA');
    return {
      eligible: blockers.length === 0, blockers, suggested_priority: relief.priority,
      suggestion_confidence: relief.priority ? 'NORMAL' : 'LOW',
      suggested_priority_basis: relief.insufficient || input.peopleAffected == null ? 'INCOMPLETE_INFO' : 'COMPLETE',
      sources: relief.priority ? (merged ? ['BACKEND_RULES', 'AI'] : ['BACKEND_RULES']) : [],
      reason_codes: [],
    };
  }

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
    && ai.source === 'GEMINI' && ai.suggested_priority === 'P1';
  if (input.ruleAdvisory.reason_codes.includes('URGENT_MEDICAL_REVIEW_REQUIRED') && !aiCritical) blockers.push('URGENT_MEDICAL_REVIEW');
  if (!levels.length) blockers.push('INSUFFICIENT_DATA');
  const rank = (level: RiskAttentionLevel) => Number(levelPriority[level].slice(1));
  const best = levels.reduce<typeof levels[number] | null>((current, item) => !current || rank(item.level) < rank(current.level) ? item : current, null);
  // A declared life threat or urgent-medical wording is never suggested below P2; with no signal at all
  // the provisional flag is P3 (never silently P4) and marked LOW confidence.
  const urgent = Boolean(input.declaredDanger) || input.ruleAdvisory.reason_codes.includes('URGENT_MEDICAL_REVIEW_REQUIRED');
  const base = best ? levelPriority[best.level] : 'P3';
  // A provisional signal may raise verification urgency, never authorize a shortcut.
  const pending = input.aiAdvisory;
  const review = pending?.provisional && pending.status === 'COMPLETED' && pending.review_status !== 'REJECTED'
    ? pending.suggested_priority : null;
  const needsVerification = (review === 'P1' || review === 'P2') && Number(review.slice(1)) < Number(base.slice(1));
  if (needsVerification && !blockers.includes('INSUFFICIENT_DATA')) blockers.push('INSUFFICIENT_DATA');
  const suggested = needsVerification ? review : urgent && Number(base.slice(1)) > 2 ? 'P2' : base;
  return {
    eligible: blockers.length === 0,
    blockers,
    suggested_priority: suggested,
    suggestion_confidence: best && !needsVerification ? 'NORMAL' : 'LOW',
    suggested_priority_basis: needsVerification || input.peopleAffected == null ? 'INCOMPLETE_INFO' : 'COMPLETE',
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
