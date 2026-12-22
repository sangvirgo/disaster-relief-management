import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { aiInputHash, buildAiAssessmentInput, type AiAssessmentFacts } from './ai-risk';

import { isRelief, reliefInput } from './relief-priority';

export interface StoredAssessmentFacts extends AiAssessmentFacts {
  version: number;
  workCycle: number;
  latitude: number | null;
  longitude: number | null;
}
export const ADVISORY_PROMPT_VERSION = 'v33';
export const RELIEF_PROMPT_VERSION = 'v34';

export function advisoryPromptVersion(facts: AiAssessmentFacts): string {
  return isRelief(facts) ? RELIEF_PROMPT_VERSION : ADVISORY_PROMPT_VERSION;
}

export function aiAssessmentHash(facts: AiAssessmentFacts, requestVersion: number, workCycle: number, promptVersion = advisoryPromptVersion(facts)): string {
  return aiInputHash(JSON.stringify({
    schema_version: 'v7', prompt_version: promptVersion, request_version: Number(requestVersion), work_cycle: Number(workCycle),
    input_mode: 'SANITIZED_NARRATIVE',
    ...(promptVersion === RELIEF_PROMPT_VERSION && facts.reporterDeclaredDanger ? {reporter_declared_danger:true} : {}),
    input: isRelief(facts) ? reliefInput(facts) : buildAiAssessmentInput(facts),
    relief_items_text: isRelief(facts) ? reliefInput(facts).relief_items_text : null,
  }));
}

export function isAiAdvisoryFresh(advisory: Record<string, unknown>, facts: AiAssessmentFacts, workCycle: number): boolean {
  const version = Number(advisory.request_version);
  if (!Number.isInteger(version) || version <= 0) return false;
  // Legacy hashes remain readable until the input changes.
  return advisory.input_hash === aiAssessmentHash(facts, version, workCycle)
    || advisory.input_hash === aiAssessmentHash(facts, version, workCycle, isRelief(facts) ? 'v30' : 'v32');
}

export async function loadAssessmentFacts(manager: Pick<EntityManager, 'query'>, requestId: string): Promise<StoredAssessmentFacts> {
  const rows = await manager.query(
    `SELECT r.version,r.work_cycle AS "workCycle",r.incident_category_code AS "incidentCategoryCode",r.description,r.relief_items_text AS "reliefItemsText",
            r.reporter_declared_danger AS "reporterDeclaredDanger",r.needs_rescue AS "needsRescue",
            r.needs_relief_supplies AS "needsReliefSupplies",s.people_affected AS "peopleAffected",
            s.children_count AS "childrenCount",s.elderly_count AS "elderlyCount",
            ST_Y(s.location::geometry) AS latitude,ST_X(s.location::geometry) AS longitude
       FROM assistance_request r JOIN request_subject s ON s.request_id=r.id WHERE r.id=$1`, [requestId],
  ) as StoredAssessmentFacts[];
  if (!rows[0]) throw new AppError('INTERNAL_ERROR', { status: 500 });
  return rows[0];
}

export const assessmentFields = ['description', 'relief_items_text', 'people_affected', 'children_count', 'elderly_count', 'reporter_declared_danger', 'needs_rescue', 'needs_relief_supplies'];

// Call inside the fact-update transaction: the hash always describes persisted values. False when these facts are already recorded.
export async function enqueueAiAdvisory(manager: Pick<EntityManager, 'query'>, requestId: string): Promise<boolean> {
  const facts = await loadAssessmentFacts(manager, requestId);
  const created = await manager.query(
    `INSERT INTO ai_advisory (request_id,request_version,input_hash,model,prompt_version,schema_version,risk_score,reason_codes)
     VALUES ($1,$2,$3,$4,$7,'v5',$5,$6) ON CONFLICT (request_id,input_hash) DO NOTHING RETURNING id`,
    [requestId, Number(facts.version), aiAssessmentHash(facts, facts.version, facts.workCycle),
      process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite', null, [], advisoryPromptVersion(facts)],
  ) as unknown[] | undefined;
  return Boolean(created?.length);
}
