/* eslint-disable no-console */
/**
 * Offline evaluation of SOS priority suggestion (deterministic methods only; no Gemini/Ollama/network AI).
 *
 *   cd backend && npx tsx apps/response/scripts/eval-priority.ts [--split dev|test|all] [--publish]
 *
 * --m2          prints only keyword-based v2 metrics and exits without writing or publishing.
 * --split dev   prints dev metrics only (development; writes nothing).
 * --split test  (or all) scores dev, test and pooled, and writes docs/evaluation/results/2026-12-21-*.{json,md}.
 *               Refuses to score test unless the M1 policy file matches the frozen sha256.
 * --publish     inserts one row per method x split into priority_evaluation_result (C48_RESPONSE_DATABASE_URL).
 *
 * --human       uses the project team members' labels (labels/human-<n>.csv) and writes 2026-12-22-results.json only.
 *               Also scores M3, the deployed Gemini flow, from the answers stored by eval-gemini.ts (no call is made here).
 *
 * Default raters are LLM agents (A = Sonnet, B = Haiku, C = Opus). Neither rater set is a panel of rescue experts.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { riskAttentionLevel, scoreRequestRisk, type RiskFacts } from '../src/ai/ai-risk';
import { isRelief, reliefInput, reliefRules, scoreRelief } from '../src/ai/relief-priority';
import { decide, keywordFacts } from '../src/ai/tiered-v2';
import { classifyByKeywords, TRIAGE_POLICY_VERSION, TRIAGE_RULES, type TriageResult } from '../src/ai/triage-policy';

// ---------------------------------------------------------------- configuration
const FROZEN_M1_SHA256 = 'e4ff1a470da6b2b28a7505f832349cee5861865868a9885e4b1eea9a66494f9a';
const FROZEN_AT = '2026-12-21T22:08:32+07:00';
const HUMAN = process.argv.includes('--human');
const RATER_KIND = HUMAN ? 'HUMAN' : 'LLM_AGENT';
const RATER_NOTE = HUMAN ? 'project team members, forms 1-3' : 'LLM agents A=Sonnet B=Haiku C=Opus';
const RUN_DATE = HUMAN ? '2026-12-22' : '2026-12-21';
const BOOTSTRAP = 2000;
const SEED = 20261221;
const RATERS = [
  { id: 'A', model: HUMAN ? 'form 1' : 'Sonnet', file: HUMAN ? 'human-1' : 'rater-A' },
  { id: 'B', model: HUMAN ? 'form 2' : 'Haiku', file: HUMAN ? 'human-2' : 'rater-B' },
  { id: 'C', model: HUMAN ? 'form 3' : 'Opus', file: HUMAN ? 'human-3' : 'rater-C' },
] as const;
const THRESHOLDS = { kappa: 0.6, p1Undertriage: 0.1 };

const backendRoot = process.cwd();
const repoRoot = resolve(backendRoot, '..');
const evalDir = join(repoRoot, 'docs/evaluation');
const resultsDir = join(evalDir, 'results');
const m1File = join(backendRoot, 'apps/response/src/ai/triage-policy.ts');

type P = 'P1' | 'P2' | 'P3' | 'P4';
type Label = P | 'INSUFFICIENT';
type Pred = P | null;
type Split = 'dev' | 'test' | 'all';
const LEVELS: P[] = ['P1', 'P2', 'P3', 'P4'];
const ord = (value: P) => Number(value.slice(1));

interface EvalCase {
  case_id: string; group: string; split: 'dev' | 'test'; description: string;
  people_affected: number | null; children_count: number | null; elderly_count: number | null;
  needs_rescue: boolean; needs_relief_supplies: boolean; reporter_declared_danger: boolean | number | string | null;
  relief_items_text: string | null; difficulty: string;
}

// ---------------------------------------------------------------- arguments
const args = process.argv.slice(2);
const splitArg = (args[args.indexOf('--split') + 1] ?? 'all') as Split;
const split: Split = args.includes('--split') && ['dev', 'test', 'all'].includes(splitArg) ? splitArg : 'all';
const publish = args.includes('--publish');

// ---------------------------------------------------------------- data
const allCases = JSON.parse(readFileSync(join(evalDir, 'priority-cases.json'), 'utf8')) as EvalCase[];
const declared = (value: EvalCase['reporter_declared_danger']) => value === true || value === 1 || value === '1' || value === 'true';

function readLabels(rater: string): Map<string, Label> {
  const map = new Map<string, Label>();
  const lines = readFileSync(join(evalDir, `labels/${rater}.csv`), 'utf8').trim().split(/\r?\n/u).slice(1);
  for (const line of lines) {
    const [id, label] = line.split(',');
    if (!id || !label) continue;
    const value = label.trim() as Label;
    if (![...LEVELS, 'INSUFFICIENT'].includes(value)) throw new Error(`Invalid label ${label} for ${id} (rater ${rater})`);
    map.set(id.trim(), value);
  }
  return map;
}
const labels = Object.fromEntries(RATERS.map(rater => [rater.id, readLabels(rater.file)])) as Record<'A' | 'B' | 'C', Map<string, Label>>;
const raterLabels = (id: string): Label[] => RATERS.map(rater => {
  const value = labels[rater.id].get(id);
  if (!value) throw new Error(`Missing label for ${id} (rater ${rater.id})`);
  return value;
});

/** Majority of three; INSUFFICIENT is its own category. All differ -> median ordinal (more urgent of two if one is INSUFFICIENT). */
function reference(id: string): { label: Label; rule: 'MAJORITY' | 'MEDIAN' } {
  const values = raterLabels(id);
  const majority = values.find(value => values.filter(other => other === value).length >= 2);
  if (majority) return { label: majority, rule: 'MAJORITY' };
  const ordinal = values.filter((value): value is P => value !== 'INSUFFICIENT').sort((left, right) => ord(left) - ord(right));
  const median = ordinal.length === 3 ? ordinal[1]! : ordinal[0]!;
  return { label: median, rule: 'MEDIAN' };
}

// ---------------------------------------------------------------- methods
const facts = (item: EvalCase): RiskFacts => ({
  description: item.description, reliefItemsText: item.relief_items_text, reporterDeclaredDanger: declared(item.reporter_declared_danger),
  peopleAffected: item.people_affected, childrenCount: item.children_count, elderlyCount: item.elderly_count,
  needsRescue: item.needs_rescue, needsReliefSupplies: item.needs_relief_supplies,
});
const levelToP = { CRITICAL: 'P1', HIGH: 'P2', ELEVATED: 'P3', STANDARD: 'P4' } as const;

interface MethodOutput { pred: Pred; path: string; detail: string }
type MethodId = 'M0' | 'M0-FT' | 'M1' | 'M2' | 'M3';
const METHODS: MethodId[] = HUMAN ? ['M0', 'M0-FT', 'M1', 'M3'] : ['M0', 'M0-FT', 'M1'];

// Keep the 2026-12-21 baselines independent of the live policy.
function ruleAdvisory(input: RiskFacts) {
  if (isRelief(input)) {
    const data = reliefInput(input);
    const relief = scoreRelief(reliefRules(data), data);
    return {relief, level:relief.level, score:relief.score, reason_codes:[] as string[]};
  }
  const risk = scoreRequestRisk(input);
  return {level:riskAttentionLevel(risk.score),score:risk.score,reason_codes:risk.reasonCodes};
}

function runM0(item: EvalCase): MethodOutput {
  const advisory = ruleAdvisory(facts(item));
  if (advisory.relief) {
    return { pred: advisory.relief.priority, path: 'relief-v1 (reliefRules -> scoreRelief)',
      detail: `score=${advisory.relief.score ?? 'null'} insufficient=${advisory.relief.insufficient}` };
  }
  return { pred: advisory.level ? levelToP[advisory.level] : null, path: 'v3 (scoreRequestRisk -> riskAttentionLevel)',
    detail: `score=${advisory.score ?? 'null'} ${advisory.reason_codes.join('+')}` };
}
function runM0FT(item: EvalCase): MethodOutput {
  const advisory = ruleAdvisory(facts(item));
  const base = runM0(item).pred;
  const urgent = declared(item.reporter_declared_danger) || advisory.reason_codes.includes('URGENT_MEDICAL_REVIEW_REQUIRED');
  const pred = advisory.relief ? base : urgent && base !== 'P1' ? 'P2' : base ?? 'P3';
  return {pred,path:advisory.relief ? 'fast-track relief' : 'fast-track rescue',detail:'historical no-AI shortcut'};
}
const m1Input = (item: EvalCase) => ({ ...item, reporter_declared_danger: declared(item.reporter_declared_danger) });
function runM2(item:EvalCase):MethodOutput {
  const input=m1Input(item);
  const result=decide(input,keywordFacts(input));
  return {pred:result.winner?.tier??null,path:'tiered-v2',detail:result.winner?.id??'no rule'};
}
interface GeminiAnswers {
  model: string; policy_version: string; code_commit: string;
  answers: Array<{ case_id: string; suggested_priority: Pred; model_priority: Pred; rule_id: string | null; insufficient: boolean | null; error: string | null }>;
}
const gemini = HUMAN ? JSON.parse(readFileSync(join(resultsDir, '2026-12-22-gemini-answers.json'), 'utf8')) as GeminiAnswers : null;
const geminiAnswers = new Map(gemini?.answers.map(answer => [answer.case_id, answer]));
function runM3(item: EvalCase): MethodOutput {
  if (!gemini) return { pred: null, path: 'not scored', detail: '' };
  const answer = geminiAnswers.get(item.case_id);
  if (!answer) throw new Error(`Missing Gemini answer for ${item.case_id}; run eval-gemini.ts`);
  return { pred: answer.suggested_priority, path: `${gemini.model} + ${gemini.policy_version}`, detail: answer.error ?? answer.rule_id ?? 'no rule' };
}
function runM1(item: EvalCase): MethodOutput & { result: TriageResult } {
  const result = classifyByKeywords(m1Input(item));
  return { pred: result.priority, path: TRIAGE_POLICY_VERSION, detail: result.rule ?? 'no rule', result };
}

// ---------------------------------------------------------------- statistics
function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Quadratic weighted Cohen's kappa over P1..P4 pairs. NaN when undefined (no expected disagreement). */
function weightedKappa(pairs: Array<[P, P]>): number {
  const n = pairs.length;
  if (!n) return Number.NaN;
  const k = 4;
  const observed = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const rows = new Array<number>(k).fill(0);
  const cols = new Array<number>(k).fill(0);
  for (const [left, right] of pairs) {
    const i = ord(left) - 1, j = ord(right) - 1;
    observed[i]![j]! += 1; rows[i]! += 1; cols[j]! += 1;
  }
  let numerator = 0, denominator = 0;
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
    const weight = ((i - j) ** 2) / ((k - 1) ** 2);
    numerator += weight * observed[i]![j]! / n;
    denominator += weight * (rows[i]! * cols[j]!) / (n * n);
  }
  return denominator === 0 ? Number.NaN : 1 - numerator / denominator;
}

/** Fleiss' kappa (unweighted) for a fixed number of raters per subject. */
function fleissKappa(rows: Label[][]): number {
  const categories: Label[] = [...LEVELS, 'INSUFFICIENT'];
  const n = rows.length;
  if (!n) return Number.NaN;
  const raters = rows[0]!.length;
  const totals = new Array<number>(categories.length).fill(0);
  let agreement = 0;
  for (const row of rows) {
    const counts = categories.map(category => row.filter(value => value === category).length);
    counts.forEach((value, index) => { totals[index]! += value; });
    agreement += (counts.reduce((sum, value) => sum + value * value, 0) - raters) / (raters * (raters - 1));
  }
  const pBar = agreement / n;
  const pe = totals.reduce((sum, value) => sum + (value / (n * raters)) ** 2, 0);
  return pe === 1 ? Number.NaN : (pBar - pe) / (1 - pe);
}

function percentile(sorted: number[], q: number): number {
  if (!sorted.length) return Number.NaN;
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position), high = Math.ceil(position);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (position - low);
}

function binomialTwoSided(b: number, c: number): number {
  const n = b + c;
  if (!n) return 1;
  const k = Math.min(b, c);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}
function logChoose(n: number, k: number): number {
  let value = 0;
  for (let i = 1; i <= k; i++) value += Math.log(n - k + i) - Math.log(i);
  return value;
}

// ---------------------------------------------------------------- scoring
interface Row { item: EvalCase; raters: Label[]; ref: Label; refRule: 'MAJORITY' | 'MEDIAN'; preds: Record<MethodId, MethodOutput> }

function buildRows(cases: EvalCase[]): Row[] {
  return cases.map(item => {
    const ref = reference(item.case_id);
    return { item, raters: raterLabels(item.case_id), ref: ref.label, refRule: ref.rule,
      preds: { M0: runM0(item), 'M0-FT': runM0FT(item), M1: runM1(item), M2: runM2(item), M3: runM3(item) } };
  });
}

interface PointMetrics {
  n_cases: number; n_evaluable: number; n_ref_insufficient: number; n_covered: number;
  coverage: number; abstention: number; kappa: number; exact_agreement: number; exact_agreement_covered: number;
  n_ref_p1: number; p1_undertriage: number; p1_undertriage_count: number; overtriage: number; undertriage_any: number;
}

function pointMetrics(rows: Row[], method: MethodId): PointMetrics {
  const evaluable = rows.filter(row => row.ref !== 'INSUFFICIENT');
  const covered = evaluable.filter(row => row.preds[method].pred !== null);
  const exact = evaluable.filter(row => row.preds[method].pred === row.ref).length;
  const refP1 = evaluable.filter(row => row.ref === 'P1');
  const missedP1 = refP1.filter(row => row.preds[method].pred !== 'P1').length;
  const over = covered.filter(row => ord(row.preds[method].pred!) < ord(row.ref as P)).length;
  const under = evaluable.filter(row => row.preds[method].pred === null || ord(row.preds[method].pred!) > ord(row.ref as P)).length;
  const ratio = (a: number, b: number) => (b ? a / b : Number.NaN);
  return {
    n_cases: rows.length, n_evaluable: evaluable.length, n_ref_insufficient: rows.length - evaluable.length, n_covered: covered.length,
    coverage: ratio(covered.length, evaluable.length), abstention: ratio(evaluable.length - covered.length, evaluable.length),
    kappa: weightedKappa(covered.map(row => [row.ref as P, row.preds[method].pred!])),
    exact_agreement: ratio(exact, evaluable.length), exact_agreement_covered: ratio(exact, covered.length),
    n_ref_p1: refP1.length, p1_undertriage: ratio(missedP1, refP1.length), p1_undertriage_count: missedP1,
    overtriage: ratio(over, evaluable.length), undertriage_any: ratio(under, evaluable.length),
  };
}

type CiKey = 'kappa' | 'exact_agreement' | 'p1_undertriage' | 'overtriage' | 'coverage';
const CI_KEYS: CiKey[] = ['kappa', 'exact_agreement', 'p1_undertriage', 'overtriage', 'coverage'];

function bootstrap(rows: Row[], method: MethodId, seed: number): Record<CiKey, [number, number]> {
  const random = mulberry32(seed);
  const groups = [...new Set(rows.map(row => row.item.group))];
  const byGroup = new Map(groups.map(group => [group, rows.filter(row => row.item.group === group)]));
  const samples: Record<CiKey, number[]> = { kappa: [], exact_agreement: [], p1_undertriage: [], overtriage: [], coverage: [] };
  for (let b = 0; b < BOOTSTRAP; b++) {
    const sample: Row[] = [];
    for (let g = 0; g < groups.length; g++) sample.push(...byGroup.get(groups[Math.floor(random() * groups.length)]!)!);
    const metrics = pointMetrics(sample, method);
    for (const key of CI_KEYS) if (Number.isFinite(metrics[key])) samples[key].push(metrics[key]);
  }
  return Object.fromEntries(CI_KEYS.map(key => {
    const sorted = samples[key].sort((a, z) => a - z);
    return [key, [percentile(sorted, 0.025), percentile(sorted, 0.975)]];
  })) as Record<CiKey, [number, number]>;
}

function confusion(rows: Row[], method: MethodId) {
  const columns = [...LEVELS, 'ABSTAIN'] as const;
  const matrix: Record<string, Record<string, number>> = {};
  for (const ref of [...LEVELS, 'INSUFFICIENT'] as Label[]) {
    matrix[ref] = Object.fromEntries(columns.map(column => [column, 0]));
  }
  for (const row of rows) matrix[row.ref]![row.preds[method].pred ?? 'ABSTAIN']! += 1;
  return matrix;
}

function interRater(rows: Row[]) {
  const pairs: Array<{ pair: string; n: number; kappa: number; exact: number }> = [];
  for (let i = 0; i < RATERS.length; i++) for (let j = i + 1; j < RATERS.length; j++) {
    const both = rows.filter(row => row.raters[i] !== 'INSUFFICIENT' && row.raters[j] !== 'INSUFFICIENT');
    pairs.push({
      pair: `${RATERS[i]!.id}(${RATERS[i]!.model})-${RATERS[j]!.id}(${RATERS[j]!.model})`, n: both.length,
      kappa: weightedKappa(both.map(row => [row.raters[i] as P, row.raters[j] as P])),
      exact: rows.filter(row => row.raters[i] === row.raters[j]).length / rows.length,
    });
  }
  const unanimous = rows.filter(row => row.raters.every(value => value === row.raters[0])).length;
  return {
    pairwise: pairs, mean_pairwise_kappa: pairs.reduce((sum, pair) => sum + pair.kappa, 0) / pairs.length,
    fleiss_kappa_unweighted: fleissKappa(rows.map(row => row.raters)), unanimous, n: rows.length,
    no_majority_median_used: rows.filter(row => row.refRule === 'MEDIAN').map(row => row.item.case_id),
    reference_insufficient: rows.filter(row => row.ref === 'INSUFFICIENT').map(row => row.item.case_id),
  };
}

function mcnemar(rows: Row[], left: MethodId, right: MethodId, correct: (row: Row, method: MethodId) => boolean, filter: (row: Row) => boolean) {
  const subset = rows.filter(filter);
  let b = 0, c = 0, both = 0, neither = 0;
  for (const row of subset) {
    const l = correct(row, left), r = correct(row, right);
    if (l && !r) b++; else if (!l && r) c++; else if (l && r) both++; else neither++;
  }
  const chi2 = b + c ? ((Math.abs(b - c) - 1) ** 2) / (b + c) : 0;
  return { n: subset.length, [`${left}_only_correct`]: b, [`${right}_only_correct`]: c, both_correct: both, neither_correct: neither,
    exact_binomial_p: binomialTwoSided(b, c), chi2_continuity: chi2 };
}

// ---------------------------------------------------------------- sensitivity (copy of scoreRequestRisk with multipliers)
interface Multipliers {
  catastrophic: number; fire: number; flood: number; children: number; elderly: number; largeGroup: number;
  injury: number; rescue: number; reliefOnly: number; p1: number; p2: number; elevated: number;
}
const ONE: Multipliers = { catastrophic: 1, fire: 1, flood: 1, children: 1, elderly: 1, largeGroup: 1, injury: 1, rescue: 1, reliefOnly: 1, p1: 1, p2: 1, elevated: 1 };

function scoreRequestRiskCopy(input: RiskFacts, m: Multipliers): number | null {
  const text = (input.description ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let score = 0;
  const reasons: string[] = [];
  const add = (points: number, code: string) => { score += points; reasons.push(code); };
  const trapped = /\b(mac ket|bi ket|ket trong|ket duoi|ket nua nguoi|bi vui|vui lap)\b/u.test(text)
    && !/\b(khong|chua)\s+(?:(?:co\s+)?(?:ai|nguoi)\s+)?(?:bi\s+)?(?:mac\s+)?ket\b/u.test(text);
  const catastrophicTrapping = /\b(no tung|phat no|sap nha|nha sap|sap tuong|do nat)\b/u.test(text) && trapped;
  if (catastrophicTrapping) add(80 * m.catastrophic, 'CATASTROPHIC_TRAPPING');
  const smokeOrFire = /\b(chay nha|lua chay|khoi lua|khoi day|khoi nghi ngut|ngat khoi|bep ga boc khoi)\b/u.test(text);
  const oxygenDanger = /\b(thieu oxi|thieu oxy|ngat khoi|ngat tho|khong tho duoc|sac khoi)\b/u.test(text)
    && !/\b(khong|chua)\s+(?:bi\s+)?(?:thieu\s+oxi|thieu\s+oxy|ngat\s+khoi|ngat\s+tho|sac\s+khoi)\b/u.test(text);
  const fireSmokeEntrapment = !catastrophicTrapping && smokeOrFire && (trapped || oxygenDanger);
  if (fireSmokeEntrapment) add(80 * m.fire, 'FIRE_SMOKE_ENTRAPMENT');
  if (/lu lut|nuoc dang|nuoc len|mac ket|tren mai|bi co lap/.test(text)) add(25 * m.flood, 'FLOOD_OR_TRAPPED');
  if ((input.childrenCount ?? 0) > 0) add(Math.min(20 * m.children, (12 + Math.min(4, input.childrenCount!) * 2) * m.children), 'CHILDREN_PRESENT');
  if ((input.elderlyCount ?? 0) > 0) add(10 * m.elderly, 'ELDERLY_PRESENT');
  if ((input.peopleAffected ?? 0) >= 10) {
    add(Math.min(12, 4 + Math.floor(((input.peopleAffected ?? 10) - 10) / 10) * 2) * m.largeGroup, 'LARGE_GROUP_AFFECTED');
  }
  const urgentMedicalRisk = /kho tho|bat tinh|ngat xiu|cap cuu/.test(text) || oxygenDanger;
  if (!urgentMedicalRisk && /bi thuong|chay mau/.test(text)) add(15 * m.injury, 'INJURY_OR_MEDICAL');
  const directLifeThreat = catastrophicTrapping || fireSmokeEntrapment;
  const hasRiskEvidence = directLifeThreat || reasons.includes('FLOOD_OR_TRAPPED') || reasons.includes('INJURY_OR_MEDICAL');
  if (input.needsRescue) add(6 * m.rescue, 'RESCUE_REQUESTED');
  if (input.needsReliefSupplies && !input.needsRescue) add(3 * m.reliefOnly, 'RELIEF_SUPPLIES_ONLY');
  return (!urgentMedicalRisk || directLifeThreat) && hasRiskEvidence ? Math.min(100, score) : null;
}
function levelCopy(score: number | null, m: Multipliers): Pred {
  if (score === null) return null;
  if (score >= 76 * m.p1) return 'P1';
  if (score >= 45 * m.p2) return 'P2';
  if (score >= 20 * m.elevated) return 'P3';
  return 'P4';
}

function sensitivity(rows: Row[]) {
  const rescueRows = rows.filter(row => !runM0(row.item).path.startsWith('relief'));
  const reliefRows = rows.filter(row => runM0(row.item).path.startsWith('relief'));
  // Reproduction check at multiplier 1.0.
  const mismatches = rescueRows.filter(row => {
    const original = scoreRequestRisk(facts(row.item));
    return scoreRequestRiskCopy(facts(row.item), ONE) !== original.score
      || levelCopy(original.score, ONE) !== (riskAttentionLevel(original.score) ? levelToP[riskAttentionLevel(original.score)!] : null);
  }).map(row => row.item.case_id);
  if (mismatches.length) throw new Error(`scoreRequestRisk copy does not reproduce the original: ${mismatches.join(',')}`);
  const base = new Map(rescueRows.map(row => [row.item.case_id, levelCopy(scoreRequestRiskCopy(facts(row.item), ONE), ONE)]));
  const out: Array<{ parameter: string; factor: number; changed: number; changed_cases: string[]; agreement_change: number }> = [];
  for (const key of Object.keys(ONE) as Array<keyof Multipliers>) {
    for (const factor of [0.8, 1.2]) {
      const m = { ...ONE, [key]: factor };
      const changed = rescueRows.filter(row => levelCopy(scoreRequestRiskCopy(facts(row.item), m), m) !== base.get(row.item.case_id));
      const delta = changed.reduce((sum, row) => {
        const after = levelCopy(scoreRequestRiskCopy(facts(row.item), m), m);
        return sum + Number(after === row.ref) - Number(base.get(row.item.case_id) === row.ref);
      }, 0);
      out.push({ parameter: key, factor, changed: changed.length, changed_cases: changed.map(row => row.item.case_id), agreement_change: delta });
    }
  }
  // Relief path: thresholds only (scoreRelief also feeds riskAttentionLevel); reserve cases stay STANDARD.
  const reliefOut: Array<{ parameter: string; factor: number; changed: number; changed_cases: string[] }> = [];
  const reliefBase = (row: Row) => runM0(row.item).pred;
  for (const key of ['p1', 'p2', 'elevated'] as const) {
    for (const factor of [0.8, 1.2]) {
      const m = { ...ONE, [key]: factor };
      const changed = reliefRows.filter(row => {
        const advisory = ruleAdvisory(facts(row.item));
        const relief = advisory.relief!;
        if (relief.score === null) return false;
        const reserve = relief.level === 'STANDARD'; // scoreRelief returns STANDARD only for reserve requests
        const varied = reserve ? 'P4' : levelCopy(Math.max(20, relief.score), m);
        return varied !== reliefBase(row);
      });
      reliefOut.push({ parameter: `relief_${key}_threshold`, factor, changed: changed.length, changed_cases: changed.map(row => row.item.case_id) });
    }
  }
  // M1 has no weights or thresholds; the meaningful analogue is removing one rule at a time.
  const m1Ablation = TRIAGE_RULES.map(rule => {
    const decided = rows.filter(row => classifyByKeywords(m1Input(row.item)).rule === rule.id);
    return { rule: rule.id, tier: rule.tier, decides_cases: decided.length, cases: decided.map(row => row.item.case_id) };
  });
  return { reproduction_check: { rescue_cases: rescueRows.length, mismatches: 0 }, m0_rescue: out, m0_relief_thresholds: reliefOut, m1_rules: m1Ablation };
}

// ---------------------------------------------------------------- run
const sha = createHash('sha256').update(readFileSync(m1File)).digest('hex');
const scoreTest = split !== 'dev';
if (scoreTest && sha !== FROZEN_M1_SHA256) {
  console.error(`M1 policy file sha256 ${sha} differs from the frozen ${FROZEN_M1_SHA256}. Refusing to score the test split.`);
  process.exit(2);
}
const rowsBySplit: Partial<Record<Split, Row[]>> = {};
rowsBySplit.dev = buildRows(allCases.filter(item => item.split === 'dev'));
if (scoreTest) {
  rowsBySplit.test = buildRows(allCases.filter(item => item.split === 'test'));
  rowsBySplit.all = [...rowsBySplit.dev, ...rowsBySplit.test];
}
const splits = (Object.keys(rowsBySplit) as Split[]);

const fmt = (value: number, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');
const pct = (value: number) => (Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'n/a');

// --m2 prints an isolated deterministic addendum. Never overwrite or publish the frozen run.
if (args.includes('--m2')) {
  for (const name of splits) console.log('M2', name, pointMetrics(rowsBySplit[name]!, 'M2'));
  process.exit(0);
}
const results: Record<string, unknown> = {};
const methodResults: Array<{ method: MethodId; split: Split; metrics: PointMetrics; ci: Record<CiKey, [number, number]>; confusion: ReturnType<typeof confusion>; reference_insufficient_predictions: Record<string, Pred> }> = [];
const raterResults: Partial<Record<Split, ReturnType<typeof interRater>>> = {};
for (const name of splits) {
  const rows = rowsBySplit[name]!;
  raterResults[name] = interRater(rows);
  METHODS.forEach((method, index) => {
    methodResults.push({
      method, split: name, metrics: pointMetrics(rows, method), ci: bootstrap(rows, method, SEED + index * 7919 + name.length),
      confusion: confusion(rows, method),
      reference_insufficient_predictions: Object.fromEntries(rows.filter(row => row.ref === 'INSUFFICIENT').map(row => [row.item.case_id, row.preds[method].pred])),
    });
  });
}

for (const result of methodResults) {
  const m = result.metrics;
  console.log(`${result.split.padEnd(4)} ${result.method.padEnd(5)} n=${m.n_cases} eval=${m.n_evaluable} cov=${pct(m.coverage)} kappa=${fmt(m.kappa)} [${fmt(result.ci.kappa[0])},${fmt(result.ci.kappa[1])}] exact=${pct(m.exact_agreement)} P1-under=${m.p1_undertriage_count}/${m.n_ref_p1}=${pct(m.p1_undertriage)} [${pct(result.ci.p1_undertriage[0])},${pct(result.ci.p1_undertriage[1])}] over=${pct(m.overtriage)} abst=${pct(m.abstention)}`);
}
for (const name of splits) {
  const r = raterResults[name]!;
  console.log(`${name} inter-rater (${RATER_KIND}): ${r.pairwise.map(pair => `${pair.pair} qwk=${fmt(pair.kappa)}`).join('; ')}; mean=${fmt(r.mean_pairwise_kappa)} fleiss=${fmt(r.fleiss_kappa_unweighted)} median-ref=${r.no_majority_median_used.length} ref-INSUFFICIENT=${r.reference_insufficient.length}`);
}
if (!scoreTest) {
  console.log(`dev only: nothing written. M1 sha256 ${sha}${sha === FROZEN_M1_SHA256 ? ' (frozen)' : ' (NOT the frozen version)'}`);
  process.exit(0);
}

const test = rowsBySplit.test!;
const exactCorrect = (row: Row, method: MethodId) => row.preds[method].pred === row.ref;
const p1Correct = (row: Row, method: MethodId) => row.preds[method].pred === 'P1';
const evaluable = (row: Row) => row.ref !== 'INSUFFICIENT';
const mcnemarResults = {
  'M0_vs_M1_exact': mcnemar(test, 'M0', 'M1', exactCorrect, evaluable),
  'M0_vs_M1_p1': mcnemar(test, 'M0', 'M1', p1Correct, row => row.ref === 'P1'),
  'M0-FT_vs_M1_exact': mcnemar(test, 'M0-FT', 'M1', exactCorrect, evaluable),
  'M0-FT_vs_M1_p1': mcnemar(test, 'M0-FT', 'M1', p1Correct, row => row.ref === 'P1'),
  ...(gemini ? {
    'M1_vs_M3_exact': mcnemar(test, 'M1', 'M3', exactCorrect, evaluable),
    'M1_vs_M3_p1': mcnemar(test, 'M1', 'M3', p1Correct, row => row.ref === 'P1'),
  } : {}),
};
const sens = sensitivity(rowsBySplit.all!);
const passFail = METHODS.map(method => {
  const result = methodResults.find(item => item.method === method && item.split === 'test')!;
  const kappaPass = result.metrics.kappa >= THRESHOLDS.kappa;
  const p1Pass = result.metrics.p1_undertriage <= THRESHOLDS.p1Undertriage;
  return { method, kappa: result.metrics.kappa, kappa_pass: kappaPass, p1_undertriage: result.metrics.p1_undertriage, p1_pass: p1Pass, acceptable: kappaPass && p1Pass };
});
const perCase = rowsBySplit.all!.filter(row => row.item.difficulty === 'hard' || row.ref === 'P1').map(row => ({
  case_id: row.item.case_id, split: row.item.split, difficulty: row.item.difficulty, description: row.item.description,
  relief_items_text: row.item.relief_items_text, reference: row.ref, reference_rule: row.refRule, raters: row.raters.join('/'),
  M0: row.preds.M0.pred, M0_detail: row.preds.M0.detail, 'M0-FT': row.preds['M0-FT'].pred, M1: row.preds.M1.pred, M1_rule: row.preds.M1.detail,
  ...(gemini ? { M3: row.preds.M3.pred, M3_rule: row.preds.M3.detail } : {}),
  M1_quotes: (row.preds.M1 as ReturnType<typeof runM1>).result.concepts.map(hit => `${hit.concept}: «${hit.quote}»`),
}));

Object.assign(results, {
  run_date: RUN_DATE, generated_at: new Date().toISOString(),
  rater_kind: RATER_KIND, raters: RATERS.map(rater => HUMAN ? { id: rater.id, kind: RATER_KIND, form: rater.model } : { id: rater.id, kind: RATER_KIND, model_family: rater.model }),
  rater_note: HUMAN ? 'The three raters are project team members, not rescue experts. The reference is their majority label.'
    : 'The three raters are independent LLM agents (A=Sonnet, B=Haiku, C=Opus), not human experts. The reference is an LLM consensus.',
  m1: { policy_version: TRIAGE_POLICY_VERSION, file: 'backend/apps/response/src/ai/triage-policy.ts', sha256: sha, frozen_sha256: FROZEN_M1_SHA256, frozen_at: FROZEN_AT },
  ...(gemini ? { m3: { model: gemini.model, policy_version: gemini.policy_version, code_commit: gemini.code_commit, answers: '2026-12-22-gemini-answers.json' } } : {}),
  bootstrap: { resamples: BOOTSTRAP, unit: 'paraphrase group', seed: SEED, interval: 'percentile 95%' },
  thresholds: THRESHOLDS, inter_rater: raterResults, methods: methodResults, mcnemar_test_split: mcnemarResults,
  pass_fail_test_split: passFail, sensitivity: sens, per_case: perCase,
});
mkdirSync(resultsDir, { recursive: true });
writeFileSync(join(resultsDir, `${RUN_DATE}-results.json`), `${JSON.stringify(results, null, 2)}\n`);
if (!HUMAN) writeFileSync(join(resultsDir, `${RUN_DATE}-report.md`), renderReport());
console.log(`McNemar (test): ${JSON.stringify(mcnemarResults)}`);
console.log(`Pass/fail (test): ${JSON.stringify(passFail)}`);
console.log(`Wrote docs/evaluation/results/${RUN_DATE}-results.json${HUMAN ? '' : ' and -report.md'}`);

if (publish) {
  void publishResults().then(() => console.log('Published to priority_evaluation_result.')).catch((error: unknown) => {
    console.error(`Publish failed: ${error instanceof Error ? error.message.replace(/postgres(?:ql)?:\/\/\S+/giu, '[redacted]') : 'unknown error'}`);
    process.exit(1);
  });
}

async function publishResults() {
  const url = process.env.C48_RESPONSE_DATABASE_URL;
  if (!url) throw new Error('C48_RESPONSE_DATABASE_URL is not set');
  type PgClient = { connect(): Promise<void>; query(sql: string, values?: unknown[]): Promise<unknown>; end(): Promise<void> };
  const pg = createRequire(join(backendRoot, 'package.json'))('pg') as { Client: new (config: { connectionString: string }) => PgClient };
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const runId = randomUUID();
  const num = (value: number) => (Number.isFinite(value) ? value : null);
  try {
    await client.query('BEGIN');
    for (const result of methodResults) {
      const m = result.metrics;
      await client.query(
        `INSERT INTO priority_evaluation_result (run_id, method, policy_version, split, rater_kind, n, coverage, kappa, kappa_ci_low, kappa_ci_high,
           exact_agreement, p1_undertriage, p1_undertriage_ci_low, p1_undertriage_ci_high, overtriage, abstention, details)
         VALUES ($1,$2,$3,$4,'${RATER_KIND}',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [runId, result.method, result.method === 'M1' ? TRIAGE_POLICY_VERSION : result.method === 'M3' ? 'gemini+tiered-v2' : result.method === 'M0' ? 'rules-v3+relief-v1' : 'fast-track-no-ai',
          result.split, m.n_cases, num(m.coverage), num(m.kappa), num(result.ci.kappa[0]), num(result.ci.kappa[1]), num(m.exact_agreement),
          num(m.p1_undertriage), num(result.ci.p1_undertriage[0]), num(result.ci.p1_undertriage[1]), num(m.overtriage), num(m.abstention),
          JSON.stringify({ metrics: m, ci: result.ci, confusion: result.confusion, m1_sha256: sha, raters: RATER_NOTE })],
      );
    }
    for (const name of splits) {
      const r = raterResults[name]!;
      await client.query(
        `INSERT INTO priority_evaluation_result (run_id, method, policy_version, split, rater_kind, n, coverage, kappa, kappa_ci_low, kappa_ci_high,
           exact_agreement, p1_undertriage, p1_undertriage_ci_low, p1_undertriage_ci_high, overtriage, abstention, details)
         VALUES ($1,'INTER_RATER','${HUMAN ? 'team-raters-v1' : 'llm-raters-v1'}',$2,'${RATER_KIND}',$3,1,$4,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,$5)`,
        [runId, name, r.n, num(r.mean_pairwise_kappa), JSON.stringify(r)],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

// ---------------------------------------------------------------- report
function renderReport(): string {
  const lines: string[] = [];
  const push = (...values: string[]) => lines.push(...values);
  const ci = (pair: [number, number], percent = false) => percent ? `[${pct(pair[0])}, ${pct(pair[1])}]` : `[${fmt(pair[0])}, ${fmt(pair[1])}]`;
  push(`# SOS priority suggestion: offline evaluation, ${RUN_DATE}`, '');
  push('> **Raters are AI, not experts.** The three raters are independent LLM agents (A = Sonnet, B = Haiku, C = Opus). The reference label is an LLM consensus, not a clinical or rescue-authority judgement. Every agreement figure below measures agreement with LLM agents.', '');
  push('Generated by `backend/apps/response/scripts/eval-priority.ts --split test`. Machine-readable results: `2026-12-21-results.json`. Protocol: `../priority-protocol.md`. No Gemini, Ollama or other network AI was called; only deterministic methods were evaluated.', '');
  push('## 1. Methods', '');
  push('- **M0 (current rules, no AI)**: `ruleAdvisory()` from `request-operations.fast-track.ts`, the deployed no-AI path.',
    '  - Rescue (and rescue + relief) cases: `scoreRequestRisk` → `riskAttentionLevel` (additive points; thresholds 76 / 45 / 20), CRITICAL→P1, HIGH→P2, ELEVATED→P3, STANDARD→P4. A null score is an abstention.',
    '  - Relief-only cases: `scoreRelief` does need extracted facts, but a deterministic extractor exists and is what the deployed no-AI path uses: `reliefRules()` (keyword extraction built on `statedSupplyCategories`/`statedSupplyTerms` in `packages/technical`) → `scoreRelief()` (additive points, same 76 / 45 / 20 thresholds). M0 relief is therefore applicable and is reported; `relief.priority` is the prediction, null is an abstention.',
    '- **M0-FT (fast-track suggestion, no AI)**: `assessFastTrack()` with `aiAdvisory: null`, status SUBMITTED, lane NORMAL. For rescue cases it takes the rule level, applies the declared-danger / urgent-medical floor (never below P2) and falls back to P3 with LOW confidence when there is no signal, so it never abstains on rescue. For relief cases it returns `relief.priority`.',
    `- **M1 (candidate tiered keyword policy \`${TRIAGE_POLICY_VERSION}\`)**: \`classifyByKeywords()\` in \`backend/apps/response/src/ai/triage-policy.ts\` (not wired into the app). Concepts are detected with verbatim quotes, with and without diacritics, with negation ("không", "chưa", "đã hết", "không còn", "không ai") and later-correction handling. An ordered decision table decides: the first matching rule wins; no points; people counts only break ties inside a queue; the declared-danger tick only adds a follow-up question. No concept → abstain with Vietnamese follow-up questions. Each rule cites SALT/MUCC, CDC field triage, INSARAG or Sphere.`, '');
  push('### M1 development discipline', '');
  push(`1. M1 was written while loading only \`split=dev\` cases and their labels (40 cases). The dev runner filtered on \`split === "dev"\` before printing.`,
    '2. Disclosure: before the dev filter was in place, an initial `head` of `priority-cases.json` and `rater-A.csv` displayed the first ~3 000 characters, which include test cases C-003, C-004, C-005 and C-007 (descriptions) and rater A labels for C-003 and C-004. No pattern was added because of them (for example "đột quỵ" / "không nói được" from C-003 were deliberately NOT added). Treat these four cases as weakly contaminated.',
    `3. M1 was frozen at ${FROZEN_AT}; sha256 of the file: \`${FROZEN_M1_SHA256}\`. The script refuses to score the test split if the file hash differs. Hash at this run: \`${sha}\` (${sha === FROZEN_M1_SHA256 ? 'matches' : 'DOES NOT MATCH'}).`,
    '4. The test split was then scored once. M1 was not edited after the test run; bugs found afterwards are listed as findings, not fixed. The script was re-run afterwards only to regenerate report prose (findings, wording); M1 hash and all numbers are identical because every step is deterministic (fixed bootstrap seed).', '');
  push('## 2. Reference labels and inter-rater agreement (LLM agents)', '');
  push('Reference = majority of the three raters, with INSUFFICIENT as its own category. When all three differ, the median ordinal is used (if one of them is INSUFFICIENT, the more urgent of the two ordinal labels). Cases whose reference is INSUFFICIENT are excluded from kappa and rates and reported separately.', '');
  push('| Split | n | A–B qwk | A–C qwk | B–C qwk | Mean pairwise qwk | Fleiss κ (unweighted, 5 categories) | Unanimous | Median used | Ref = INSUFFICIENT |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const name of splits) {
    const r = raterResults[name]!;
    push(`| ${name} | ${r.n} | ${r.pairwise.map(pair => fmt(pair.kappa)).join(' | ')} | ${fmt(r.mean_pairwise_kappa)} | ${fmt(r.fleiss_kappa_unweighted)} | ${r.unanimous} | ${r.no_majority_median_used.length}${r.no_majority_median_used.length ? ` (${r.no_majority_median_used.join(', ')})` : ''} | ${r.reference_insufficient.length}${r.reference_insufficient.length ? ` (${r.reference_insufficient.join(', ')})` : ''} |`);
  }
  push('', 'High agreement between LLM agents mostly reflects shared models and a shared written rubric; it is not evidence of clinical validity.', '');
  push('## 3. Results per method and split', '');
  push(`Bootstrap: ${BOOTSTRAP} resamples of paraphrase groups within each split, seed ${SEED}, percentile 95% CI. Exact agreement counts an abstention as wrong. Kappa is computed on covered (non-abstained) cases. Over-triage = method more urgent than reference, over evaluable cases.`, '');
  push('| Split | Method | n | Evaluable | Coverage [CI] | Weighted κ [95% CI] | Exact agreement [CI] | P1 under-triage [CI] | Over-triage [CI] | Abstention |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const result of methodResults) {
    const m = result.metrics;
    push(`| ${result.split} | ${result.method} | ${m.n_cases} | ${m.n_evaluable} | ${pct(m.coverage)} ${ci(result.ci.coverage, true)} | ${fmt(m.kappa)} ${ci(result.ci.kappa)} | ${pct(m.exact_agreement)} ${ci(result.ci.exact_agreement, true)} | ${m.p1_undertriage_count}/${m.n_ref_p1} = ${pct(m.p1_undertriage)} ${ci(result.ci.p1_undertriage, true)} | ${pct(m.overtriage)} ${ci(result.ci.overtriage, true)} | ${pct(m.abstention)} |`);
  }
  push('', '### Confusion matrices (rows = reference, columns = method)', '');
  for (const result of methodResults.filter(item => item.split === 'test')) {
    push(`**${result.method}, test**`, '', '| Ref \\ Method | P1 | P2 | P3 | P4 | Abstain |', '|---|---|---|---|---|---|');
    for (const [ref, row] of Object.entries(result.confusion)) push(`| ${ref} | ${['P1', 'P2', 'P3', 'P4', 'ABSTAIN'].map(column => row[column]).join(' | ')} |`);
    push('');
  }
  push('Dev and pooled confusion matrices are in the JSON file.', '');
  push('## 4. Paired comparison on the test split (McNemar)', '');
  push('| Comparison | n | Left only correct | Right only correct | Both | Neither | Exact binomial p | χ² (continuity) |', '|---|---|---|---|---|---|---|---|');
  for (const [name, value] of Object.entries(mcnemarResults)) {
    const entries = Object.entries(value);
    const left = entries.find(([key]) => key.endsWith('_only_correct'))!;
    const right = entries.filter(([key]) => key.endsWith('_only_correct'))[1]!;
    push(`| ${name.replace(/_/gu, ' ')} | ${value.n} | ${left[1]} | ${right[1]} | ${value.both_correct} | ${value.neither_correct} | ${value.exact_binomial_p < 0.0001 ? value.exact_binomial_p.toExponential(1) : fmt(value.exact_binomial_p, 4)} | ${fmt(value.chi2_continuity, 2)} |`);
  }
  push('', '"exact" = prediction equals the reference (abstain = wrong), over evaluable test cases. "p1" = prediction is P1, over reference-P1 test cases.', '');
  push('## 5. Pre-registered pass/fail (test split)', '');
  push(`Thresholds: weighted κ ≥ ${THRESHOLDS.kappa} and P1 under-triage ≤ ${THRESHOLDS.p1Undertriage * 100}%. Both are required. Reference = LLM-agent consensus.`, '');
  push('| Method | κ | κ pass | P1 under-triage | P1 pass | Acceptable |', '|---|---|---|---|---|---|');
  for (const item of passFail) push(`| ${item.method} | ${fmt(item.kappa)} | ${item.kappa_pass ? 'PASS' : 'FAIL'} | ${pct(item.p1_undertriage)} | ${item.p1_pass ? 'PASS' : 'FAIL'} | ${item.acceptable ? 'yes' : 'no'} |`);
  push('', 'The point estimate decides pass/fail as pre-registered; the CIs above show how uncertain it is.', '');
  push('## 6. Sensitivity', '');
  push(`M0 rescue path: \`scoreRequestRisk\` was copied into the script with a multiplier per weight and per threshold. Reproduction check at 1.0: ${sens.reproduction_check.rescue_cases} rescue cases (all splits), 0 mismatches in score and level. Then each parameter was moved by ±20% one at a time. "Changed" = cases whose level changes; "Δ exact" = change in exact agreement with the reference among those cases.`, '');
  push('| Parameter | ×0.8 changed | ×0.8 Δ exact | ×1.2 changed | ×1.2 Δ exact | Cases (×0.8 / ×1.2) |', '|---|---|---|---|---|---|');
  for (const key of Object.keys(ONE)) {
    const low = sens.m0_rescue.find(item => item.parameter === key && item.factor === 0.8)!;
    const high = sens.m0_rescue.find(item => item.parameter === key && item.factor === 1.2)!;
    push(`| ${key} | ${low.changed} | ${low.agreement_change >= 0 ? '+' : ''}${low.agreement_change} | ${high.changed} | ${high.agreement_change >= 0 ? '+' : ''}${high.agreement_change} | ${low.changed_cases.join(', ') || '-'} / ${high.changed_cases.join(', ') || '-'} |`);
  }
  push('', 'M0 relief path (thresholds only, same 76 / 45 / 20 cut-offs applied to the relief score):', '', '| Threshold | ×0.8 changed | ×1.2 changed |', '|---|---|---|');
  for (const key of ['p1', 'p2', 'elevated']) {
    const low = sens.m0_relief_thresholds.find(item => item.parameter === `relief_${key}_threshold` && item.factor === 0.8)!;
    const high = sens.m0_relief_thresholds.find(item => item.parameter === `relief_${key}_threshold` && item.factor === 1.2)!;
    push(`| ${key} | ${low.changed} (${low.changed_cases.join(', ') || '-'}) | ${high.changed} (${high.changed_cases.join(', ') || '-'}) |`);
  }
  push('', 'M1 has no weights and no numeric thresholds, so a ±20% perturbation does not apply. The analogue is which rule decides each case: removing a rule changes at most the cases it decides (they fall to the next matching rule or abstain).', '');
  push('| Rule | Tier | Cases decided (all splits) |', '|---|---|---|');
  for (const item of sens.m1_rules) push(`| ${item.rule} | ${item.tier} | ${item.decides_cases} |`);
  push('', '## 7. Per-case table: hard cases and every reference-P1 case', '');
  push('| Case | Split | Diff. | Description | Ref | Raters A/B/C | M0 | M0-FT | M1 (rule) |', '|---|---|---|---|---|---|---|---|---|');
  for (const row of perCase) {
    const text = `${row.description}${row.relief_items_text ? ` [hàng: ${row.relief_items_text}]` : ''}`.replace(/\|/gu, '/');
    push(`| ${row.case_id} | ${row.split} | ${row.difficulty} | ${text} | ${row.reference}${row.reference_rule === 'MEDIAN' ? '*' : ''} | ${row.raters} | ${row.M0 ?? '—'} | ${row['M0-FT'] ?? '—'} | ${row.M1 ?? '—'} (${row.M1_rule}) |`);
  }
  push('', '`—` = abstain. `*` = no majority, median used. M1 quotes per case are in the JSON file.', '');
  push('## 8. Interpretation and post-test findings (M1 not fixed)', '');
  push('- **M0 / M0-FT fail both thresholds.** The rescue path abstains on most cases because `scoreRequestRisk` only returns a score when it finds flood/trapped/injury wording, and it misses common phrasings (for example "nước lũ dâng" does not match `nuoc dang`, "kẹt trên tầng 2" does not match its trapped list, "khói đặc" is not in its smoke list). M0-FT never abstains on rescue, but its declared-danger floor stops at P2, and in this case set the rule score never reached CRITICAL (76), so without AI every reference-P1 case is under-triaged. The ±20% sensitivity moves few cases mainly because most rescue cases have a null score; this is not evidence that the weights are well chosen.',
    '- **M1 passes the kappa threshold on covered cases but fails P1 under-triage.** Its dev result was perfect (it was written on dev) and fell on test: this gap is the expected overfitting of a keyword table and is the main finding. Kappa is computed only on the cases where M1 gave an answer; abstentions count as wrong in exact agreement and as misses in P1 under-triage.',
    '- Test-split errors found after the frozen run (reported, deliberately NOT fixed in `tiered-keyword-v1`):',
    '  - Crush pattern gap: the `bị … đè` rule accepts only `lên/trên/trúng/nát/bẹp/chặt/kín` or a clause end after "đè", so "bị đè dưới đống gạch" (C-020) and "cây đổ đè giữa đường" (C-008) are missed. "dưới" was dropped by mistake when "để" was separated from "đè".',
    '  - Unresponsive wording missing: "bất động", "gọi không tỉnh", "mê man", "không nói gì" (only "không nói gì nữa"), "gọi không ai trả lời" (C-008, C-018, C-078).',
    '  - Capsized boat / clinging to a tree (C-009), voices or crying under rubble after a collapse (C-011), and stroke (C-003, deliberately not added because C-003 had been seen) are not concepts.',
    '  - Over-triage: "điện giật nhẹ … vẫn tỉnh" (C-077) still fires electrocution; "kẹt" is P1 even when the same text says people are safe for now or have been stuck for days without immediate threat (C-022, C-023, C-038); "giờ cả 3 đã tự thoát ra" is not recognised as a correction (C-079); "bị nước cuốn … người không sao" (C-048) still fires drowning.',
    '  - Abstention on P3/P4: many ordinary requests and status messages match no concept (lighting, cooking, clean-up tools, clothes, donation offers, duplicate report, "nước rút rồi", "hổng sao", "xin huỷ", "và an toàn").',
    '- These errors are exactly the brittleness that the proposed design addresses: an LLM extracts the facts with verbatim quotes (it understands new phrasings), and the same versioned decision table decides. The keyword table remains only the fallback, and its abstentions must surface as follow-up questions to the coordinator, never as a silent low priority. That combined method has not been evaluated yet.', '');
  push('## 9. Limitations', '');
  push('- **LLM raters, not experts.** The reference is the consensus of three LLM agents (Sonnet, Haiku, Opus). It shares model biases and training data, is not independent of LLM-based methods, and says nothing about real rescue practice. Expert (emergency medicine, rescue coordination) labels are needed before any claim of clinical validity.',
    '- **Synthetic cases.** The 120 cases were written by the team; real SOS text is shorter, noisier and more ambiguous. The criteria are Reliva simulation rules, not rescue-authority policy.',
    '- **Small n.** 80 test cases and 20 reference-P1 test cases; the confidence intervals are wide and one case moves test P1 under-triage by 5 percentage points.',
    '- **M1 was written by the same pipeline** (an AI agent working in this repository) that ran the evaluation, after reading the protocol whose criteria the raters also used. M1 is effectively a keyword encoding of the rater rubric, which favours it against M0. Four test cases were briefly visible before the dev filter (see §1).',
    '- **No Gemini methods yet.** The proposed design (LLM fact extraction with quotes + the same decision table) was not evaluated in this run; M1 is only its keyword fallback.',
    '- Keyword matching cannot resolve meaning it has no pattern for (new phrasings, sarcasm, multi-sentence context); this is the reason for the LLM extraction step and the follow-up questions.', '');
  return `${lines.join('\n')}\n`;
}
