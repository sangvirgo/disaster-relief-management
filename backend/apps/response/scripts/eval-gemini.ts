/* eslint-disable no-console */
/**
 * Runs the deployed Gemini flow (fact extraction, tiered-v2 table, keyword guard, danger floor) on the evaluation cases.
 *
 *   cd backend && npx tsx --env-file=.env apps/response/scripts/eval-gemini.ts [--limit <n>]
 *   cd backend && npx tsx apps/response/scripts/eval-gemini.ts --rescore   (no call: applies the current rules to the stored answers)
 *
 * Calls Gemini once per case through AiAdvisoryService itself, so the prompt, schema, validation and rules are the
 * application's own. Labels are never read here. A provider error is retried; an invalid answer is final and counts as
 * no suggestion. Raw answers are stored, cases already stored are skipped, and eval-priority.ts --human scores the file as M3.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { DataSource } from 'typeorm';
import { AiAdvisoryService } from '../src/ai/ai-advisory.service';
import { advisoryPromptVersion } from '../src/ai/ai-advisory-input';
import { TRIAGE_POLICY_VERSION } from '../src/ai/tiered-v2';

interface EvalCase {
  case_id: string; description: string; people_affected: number | null; children_count: number | null; elderly_count: number | null;
  needs_rescue: boolean; needs_relief_supplies: boolean; reporter_declared_danger: unknown; relief_items_text: string | null;
}
interface Stored {
  case_id: string; prompt_version: string; suggested_priority: string | null; model_priority: string | null; rule_id: string | null;
  insufficient: boolean | null; error: string | null; latency_ms: number; raw: unknown;
}
type Internals = {
  fallback: unknown;
  runBatch(jobs: unknown[]): Promise<Array<Record<string, unknown> | Error>>;
  generate(model: string, body: string, timeoutMs: number): Promise<unknown>;
};

const CONCURRENCY = 4;
const ATTEMPTS = 4;
const evalDir = join(resolve(process.cwd(), '..'), 'docs/evaluation');
const target = join(evalDir, 'results/2026-12-22-gemini-answers.json');
const model = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
delete process.env.GEMINI_BACKUP_MODEL; // Measure one model only.

const RESCORE = process.argv.includes('--rescore'); // Valid only while the prompt and the masked input are unchanged.
const limitAt = process.argv.indexOf('--limit');
const cases = (JSON.parse(readFileSync(join(evalDir, 'priority-cases.json'), 'utf8')) as EvalCase[])
  .slice(0, limitAt > 0 ? Number(process.argv[limitAt + 1]) : undefined);
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const previous = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) as { code_commit: string; answers: Stored[] } : null;
const stored = new Map<string, Stored>(previous?.answers.map((answer) => [answer.case_id, answer]));

async function ask(item: EvalCase): Promise<Stored | null> {
  const service = new AiAdvisoryService({} as DataSource) as unknown as Internals;
  service.fallback = null; // Gemini only: the local model must not answer for it.
  let raw: unknown = null;
  const generate = service.generate.bind(service);
  service.generate = async (...args) => (raw = RESCORE ? stored.get(item.case_id)!.raw : await generate(...args));
  const job = {
    id: item.case_id, model, incidentCategoryCode: 'UNKNOWN', description: item.description, reliefItemsText: item.relief_items_text,
    peopleAffected: item.people_affected, childrenCount: item.children_count, elderlyCount: item.elderly_count,
    reporterDeclaredDanger: [true, 1, '1', 'true'].includes(item.reporter_declared_danger as string),
    needsRescue: item.needs_rescue, needsReliefSupplies: item.needs_relief_supplies, latitude: null, longitude: null,
  };
  const startedAt = Date.now();
  const outcome = (await service.runBatch([job]))[0]!;
  const failed = outcome instanceof Error;
  if (failed && outcome.message !== 'AI_INVALID_OUTPUT') {
    console.error(`${item.case_id}: ${outcome.message}`);
    return null;
  }
  const value = failed ? {} : outcome;
  if (RESCORE && stored.get(item.case_id)!.prompt_version !== advisoryPromptVersion(job)) throw new Error('Prompt changed; collect new answers');
  return {
    case_id: item.case_id, prompt_version: advisoryPromptVersion(job), suggested_priority: (value.suggested_priority as string) ?? null,
    model_priority: (value.model_priority as string) ?? null, rule_id: (value.rule_id as string) ?? null,
    insufficient: (value.insufficient as boolean) ?? null, error: failed ? outcome.message : null, latency_ms: RESCORE ? stored.get(item.case_id)!.latency_ms : Date.now() - startedAt, raw,
  };
}

function save() {
  const answers = [...stored.values()].sort((left, right) => left.case_id.localeCompare(right.case_id));
  writeFileSync(target, `${JSON.stringify({ model, policy_version: TRIAGE_POLICY_VERSION, code_commit: RESCORE ? previous!.code_commit : commit, temperature: 0, answers }, null, 1)}\n`);
}

async function main() {
  const queue = cases.filter((item) => RESCORE === stored.has(item.case_id));
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        const answer = await ask(item);
        if (answer) { stored.set(item.case_id, answer); save(); break; }
        await delay(8_000 * attempt);
      }
    }
  }));
  const missing = cases.filter((item) => !stored.has(item.case_id)).map((item) => item.case_id);
  console.log(`${stored.size} answers stored, ${missing.length} missing ${missing.join(' ')}`);
  if (missing.length) process.exitCode = 1;
}
void main();
