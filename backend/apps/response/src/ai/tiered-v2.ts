import { classifyScoped, safetyScope, WHO_IS_SAFE_QUESTION } from './safety-scope';
import { classifyByKeywords, foldVietnamese, TRIAGE_RULES, type TriageCase, type TriagePriority } from './triage-policy';
import { reliefRules, reliefInput, isRelief } from './relief-priority';
import { correctSpelling, locateQuote } from './spelling';
import type { RiskFacts } from './ai-risk';

export const TRIAGE_POLICY_VERSION = 'tiered-v2';
const supplies = ['WATER', 'MEDICINE', 'INFANT_FOOD', 'FOOD', 'SHELTER', 'HYGIENE', 'HOUSEHOLD'];
const concepts = [
  'SEVERE_BLEEDING',
  'MINOR_BLEEDING',
  'UNRESPONSIVE',
  'BREATHING_DIFFICULTY',
  'PENETRATING_INJURY',
  'TRAPPED',
  'STRUCTURE_COLLAPSE',
  'RISING_WATER',
  'ISOLATED',
  'FIRE_SMOKE',
  'ELECTROCUTION',
  'INJURY_MINOR',
  'VULNERABLE_PRESENT',
  'SHELTER_LOST',
  'PEOPLE_SAFE',
  'CORRECTION',
  'EVACUATION',
  'NO_THREAT',
  'OCCUPIED',
  ...supplies,
];
const attributes = ['UNKNOWN', 'HEAD_NECK_TORSO', 'LIMB', 'LIVE', 'ALTERED', 'DEPLETED', 'UNDER_24H', 'SHORT', 'RESERVE'];
const accesses = ['UNKNOWN', 'ISOLATED', 'DISRUPTED', 'DIFFICULT', 'NORMAL'];
export type Fact = { concept: string; quote: string; attribute?: string; access?: string; access_quote?: string };
const choice = (values: string[]) => ({ type: 'STRING', enum: values });
export const NO_WEATHER_IMPACT = 'Chưa có dữ liệu thời tiết phù hợp.';
export const responseSchema = {
  type: 'OBJECT',
  required: ['facts'],
  properties: {
    // Information only: neither field can change the priority.
    summary: { type: 'STRING' },
    weather_impact: { type: 'STRING' },
    facts: {
      type: 'ARRAY',
      maxItems: 12,
      items: {
        type: 'OBJECT',
        required: ['concept', 'quote'],
        properties: {
          concept: choice(concepts),
          quote: { type: 'STRING' },
          // Plain strings: Gemini rejects the schema ("too many states") when every field is an enum. Values are checked in validatedFacts.
          attribute: { type: 'STRING' },
          access: { type: 'STRING' },
          access_quote: { type: 'STRING' },
        },
      },
    },
  },
};
const fold = (s: string) => foldVietnamese(s).text;
const respell = (s: string) => correctSpelling(s)?.text ?? s;
const negated = /(?:^| )(?:khong|chua|chang|khong con) (?:(?:co|ai|nguoi|nao|bi|mac|he) )*$/u;
const factKeys = Object.keys(responseSchema.properties.facts.items.properties);
/** Only a non-object output or a missing fact list rejects the whole result; a single bad fact is dropped. */
export function validatedFacts(value: unknown, input: TriageCase): Fact[] | null {
  if (!value || typeof value !== 'object') return null;
  const list = (value as { facts?: unknown }).facts;
  if (!Array.isArray(list)) return null;
  const sources = [input.description ?? '', input.relief_items_text ?? ''];
  // Always the reporter's own words, even when the model corrected the spelling while quoting.
  const evidence = (quote: unknown): string | undefined => {
    if (typeof quote !== 'string' || quote.trim().length < 2 || quote.length > 400) return undefined;
    return sources.find((s) => s.includes(quote)) !== undefined
      ? quote
      : sources.map((s) => locateQuote(s, quote)).find((found) => found !== null) ?? undefined;
  };
  const facts: Fact[] = [];
  for (const item of list.slice(0, 24) as Fact[]) {
    if (
      !item ||
      typeof item !== 'object' ||
      !concepts.includes(item.concept) ||
      typeof item.quote !== 'string' ||
      Object.keys(item).some((key) => !factKeys.includes(key)) ||
      (item.attribute !== undefined && !attributes.includes(item.attribute)) ||
      (item.access !== undefined && !accesses.includes(item.access))
    )
      continue;
    const { concept } = item;
    const quote = evidence(item.quote);
    if (quote === undefined) continue;
    const source = sources.find((s) => s.includes(quote))!;
    if (
      !['NO_THREAT', 'CORRECTION', 'PEOPLE_SAFE'].includes(concept) &&
      (negated.test(fold(respell(source.slice(0, source.lastIndexOf(quote)))).trimEnd() + ' ') ||
        /^(?:khong|chua) (?:co )?(?:ai |nguoi )?(?:bi |mac )?(?:ket|bat tinh|chay mau|kho tho|bi thuong|co lap|het)\b/u.test(
          fold(respell(quote)),
        ))
    )
      continue;
    const attribute = item.attribute ?? 'UNKNOWN';
    const accessQuote = evidence(item.access_quote);
    const access = accessQuote !== undefined ? (item.access ?? 'UNKNOWN') : 'UNKNOWN';
    facts.push({
      concept,
      quote,
      attribute,
      access,
      ...(access && access !== 'UNKNOWN' ? { access_quote: accessQuote! } : {}),
    });
  }
  return facts;
}
function hasVietnameseText(value: string): boolean {
  return /[đĐ]|[aeiouy][\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323]/iu.test(value.normalize('NFD'));
}

/**
 * Keeps the model's summary and 24-hour weather sentence only when they pass the length, Vietnamese and past-window
 * checks. An invalid field is dropped on its own; it never rejects the facts.
 */
export function validatedNarrative(value: unknown): { summary?: string; weather_impact?: string } {
  const record = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const text = (raw: unknown, min: number, max: number) => {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (trimmed.length < min || trimmed.length > max || !hasVietnameseText(trimmed)) return undefined;
    return trimmed;
  };
  const summary = text(record.summary, 20, 500);
  const impact = text(record.weather_impact, 1, 500);
  return {
    ...(summary ? { summary } : {}),
    ...(impact && !/24\s*(?:giờ|h)\s*qua/iu.test(impact) ? { weather_impact: impact } : {}),
  };
}

/**
 * The weather sentence shown to coordinators. Without a forecast the fixed sentence is used; with a forecast a model
 * sentence is kept when valid, otherwise the rain amount from the forecast is stated.
 */
export function weatherImpactFor(modelImpact: string | undefined, weather: unknown): string | undefined {
  if (weather === null) return NO_WEATHER_IMPACT;
  if (!weather || typeof weather !== 'object') return modelImpact;
  if (modelImpact) return modelImpact;
  const rain = (weather as { rain_24h_mm?: unknown }).rain_24h_mm;
  return typeof rain === 'number' && Number.isFinite(rain)
    ? `Dự báo 24 giờ tới có lượng mưa ${rain} mm. Chưa xác định được tác động cụ thể tại nơi báo tin.`
    : undefined;
}

/** Gemini sends the full schema; the local model omits weather_impact when no forecast exists. */
export function advisorySchema(hasWeather: boolean) {
  if (hasWeather) return responseSchema;
  const { weather_impact: _omitted, ...properties } = responseSchema.properties;
  return { ...responseSchema, properties };
}

const patterns: Record<string, RegExp> = {
  // Keyword only: a longer concept enum must first be tested against Gemini ("too many states").
  DROWNING: /\b(?:(?:nguoi|be|chau|con|me|bo|ba|ong|vo|chong) (?:\w+ ){0,2}chim(?! trong)|(?:thuyen|ghe|xuong|do) (?:bi )?(?:lat|chim)|lat (?:thuyen|ghe|xuong|do))\b/gu,
  MINOR_BLEEDING: /\b(?:chay mau it|chay it mau)\b/gu,
  TRAPPED: /\b(?:khong (?:the )?ra ngoai|chua ra duoc|mac ket|bi ket|ket trong|ket tren|ket duoi|(?:con|van|dang) (?:bi )?ket(?! (?:xe|noi|qua|hop)))\b/gu,
  UNRESPONSIVE: /\b(?:bat tinh|bat dong|goi khong tinh|me man|lo mo|hon me)\b/gu,
  BREATHING_DIFFICULTY: /\b(?:kho tho|ngat khoi|sac khoi|hit phai khoi|khong tho duoc|thieu ox[iy])\b/gu,
  STRUCTURE_COLLAPSE: /\b(?:nha sap|sap nha|do nat|sap tuong)\b/gu,
  FIRE_SMOKE: /\b(?:chay nha|lua chay|khoi day|khoi dac|boc chay|hoa hoan)\b/gu,
  RISING_WATER: /\bnuoc (?:lu )?(?:lai )?(?:dang |van )?(?:len|dang|tran)\b/gu,
  OCCUPIED: /\b(?:trong nha co nguoi|co nguoi trong nha|ca nha|nha toi)\b/gu,
  PENETRATING_INJURY: /\bxuyen (?:qua |vao )?(?:nguoi|dau|co|nguc|bung|lung|tay|chan|dui)\b/gu,
  EVACUATION: /\b(?:can cuu ho|so tan|di doi)\b/gu,
  NO_THREAT: /\b(?:khong co nguy hiem|khong ai bi ket)\b/gu,
};
const aliases: Record<string, string> = {
  MAJOR_HAEMORRHAGE: 'SEVERE_BLEEDING',
  TRAPPED_LIVE: 'TRAPPED',
  CUT_OFF: 'ISOLATED',
  INJURY_OR_ILLNESS: 'INJURY_MINOR',
  SHELTER_DAMAGE: 'SHELTER_LOST',
  RESOLVED_OR_SAFE: 'PEOPLE_SAFE',
  INFORMATIONAL: 'NO_THREAT',
  EVACUATION_OR_CHECK_REQUEST: 'EVACUATION',
};
export function keywordFacts(input: TriageCase, legacy = classifyByKeywords(input)): Fact[] {
  const text = input.description ?? '';
  const { map, text: plain } = foldVietnamese(text);
  const facts: Fact[] = legacy.concepts
    .map(({ concept, quote }) => ({ concept: aliases[concept] ?? concept, quote }))
    .filter((f) => concepts.includes(f.concept));
  for (const hit of legacy.concepts) {
    if (hit.concept === 'UNRESPONSIVE_OR_BREATHING') {
      facts.push({
        concept: /tho|khoi|tim tai/u.test(fold(hit.quote)) ? 'BREATHING_DIFFICULTY' : 'UNRESPONSIVE',
        quote: hit.quote,
      });
    }
  }
  for (const [concept, re] of Object.entries(patterns)) {
    for (const m of plain.matchAll(re)) {
      if (negated.test(plain.slice(0, m.index))) continue;
      const quote = text.slice(map[m.index], map[m.index + m[0].length - 1]! + 1);
      const attribute =
        concept === 'TRAPPED' && /\b(?:nguoi|keu cuu|con song|ca nha)\b/u.test(plain)
          ? 'LIVE'
          : concept === 'PENETRATING_INJURY'
            ? /(tay|chan|dui)$/u.test(m[0])
              ? 'LIMB'
              : 'HEAD_NECK_TORSO'
            : 'UNKNOWN';
      const previous = facts.find((f) => f.concept === concept && f.quote === quote);
      if (previous) previous.attribute = attribute;
      else facts.push({ concept, quote, attribute });
    }
  }
  if (input.needs_relief_supplies && !input.needs_rescue) {
    const isolated = facts.find((f) => f.concept === 'ISOLATED' && /co lap/u.test(fold(f.quote)));
    const relief = reliefRules(reliefInput({ description: text, reliefItemsText: input.relief_items_text }));
    for (const i of relief.items)
      if (supplies.includes(i.category))
        facts.push({
          concept: i.category,
          quote: i.evidence,
          attribute: i.shortage === 'SUFFICIENT_RESERVE' ? 'RESERVE' : i.shortage,
          access: i.access_evidence ? i.supply_access : isolated ? 'ISOLATED' : relief.supply_access,
          access_quote: i.access_evidence || isolated?.quote || relief.access_evidence,
        });
  }
  return facts;
}
// Published sources only. A rule with no genuine external guideline carries null and shows no source line.
const medical = 'SALT / MUCC';
const cdc = 'CDC Field Triage';
const rescue = 'INSARAG Guidelines';
const sphere = 'Sphere Handbook';
type Rule = { id: string; tier: TriagePriority; source: string | null; label: string; match: Fact[] };
export function decide(input: TriageCase, raw: Fact[]) {
  const text = input.description ?? '';
  const position = (f: Fact) => text.lastIndexOf(f.quote);
  // Someone else being safe never clears a danger; only a phrase that covers everyone does.
  const isSafety = (f: Fact) => ['PEOPLE_SAFE', 'CORRECTION'].includes(f.concept);
  const clears = (f: Fact) => position(f) < 0 || safetyScope(text, position(f), f.quote.length) === 'ALL';
  const partialSafety = raw.some((f) => isSafety(f) && position(f) >= 0 && safetyScope(text, position(f), f.quote.length) === 'SOME');
  const resolved = Math.max(-1, ...raw.filter((f) => isSafety(f) && clears(f)).map(position));
  const relief = input.needs_relief_supplies && !input.needs_rescue;
  const facts = raw.filter((f) => {
    if (supplies.includes(f.concept)) return !raw.some((next) => next.concept === f.concept && position(next) > position(f));
    return position(f) >= resolved || f.concept === 'SHELTER_LOST';
  });
  const get = (...names: string[]) => facts.find((f) => names.includes(f.concept));
  let winner: Rule | undefined;
  function rule(tier: TriagePriority, id: string, source: string | null, label: string, ...match: (Fact | undefined)[]) {
    if (!winner && match.every((f): f is Fact => !!f)) winner = { tier, id, source, label, match };
  }
  const trapped = get('TRAPPED'),
    wound = get('PENETRATING_INJURY'),
    injury = get('INJURY_MINOR', 'MINOR_BLEEDING');
  const hazard = get('STRUCTURE_COLLAPSE', 'RISING_WATER', 'FIRE_SMOKE');
  const items = facts
    .filter((f) => supplies.includes(f.concept))
    .map((f) => {
      const isolated = get('ISOLATED');
      return isolated && (!f.access || f.access === 'UNKNOWN') ? { ...f, access: 'ISOLATED', access_quote: isolated.quote } : f;
    });
  const essential = items.filter((f) => supplies.slice(0, 3).includes(f.concept));
  rule('P1', 'BLEEDING', cdc, 'Chảy máu nhiều', get('SEVERE_BLEEDING'));
  rule(
    'P1',
    'SHOCK',
    cdc,
    'Điện giật kèm rối loạn ý thức',
    facts.find((f) => f.concept === 'ELECTROCUTION' && f.attribute === 'ALTERED'),
  );
  rule('P1', 'DROWNING', null, 'Có người chìm hoặc thuyền bị lật', get('DROWNING'));
  rule('P1', 'CONSCIOUSNESS', cdc, 'Có dấu hiệu mất ý thức', get('UNRESPONSIVE'));
  rule('P1', 'BREATHING', cdc, 'Có dấu hiệu khó thở', get('BREATHING_DIFFICULTY'));
  rule(
    'P1',
    'VITAL_WOUND',
    cdc,
    'Vết thương xuyên đầu, cổ hoặc thân mình',
    facts.find((f) => f.concept === 'PENETRATING_INJURY' && f.attribute === 'HEAD_NECK_TORSO'),
  );
  rule(
    'P1',
    'LIVE_HAZARD',
    rescue,
    'Có người sống mắc kẹt trong vùng nguy hiểm',
    facts.find((f) => f.concept === 'TRAPPED' && f.attribute === 'LIVE'),
    hazard,
  );
  rule(
    'P1',
    'CUT_SUPPLY',
    sphere,
    'Đã hết hàng thiết yếu và tiếp tế bị gián đoạn',
    essential.find((f) => f.attribute === 'DEPLETED' && ['ISOLATED', 'DISRUPTED'].includes(f.access ?? '')),
  );
  rule('P2', 'TRAPPED', rescue, 'Có người mắc kẹt', trapped);
  rule('P2', 'WOUND', cdc, 'Có vết thương xuyên', wound);
  rule('P2', 'INJURY', medical, 'Có người bị thương', injury);
  rule('P2', 'OCCUPIED_WATER', null, 'Nước dâng quanh nhà có người', get('RISING_WATER'), get('OCCUPIED'));
  if (!relief) rule('P2', 'ISOLATED', null, 'Có người bị cô lập', get('ISOLATED'));
  rule(
    'P2',
    'ESSENTIAL',
    sphere,
    'Hàng thiết yếu đã hết hoặc còn dưới 24 giờ',
    essential.find((f) => ['DEPLETED', 'UNDER_24H'].includes(f.attribute ?? '')),
  );
  rule(
    'P2',
    'FOOD_ISOLATED',
    sphere,
    'Hết lương thực khi bị cô lập',
    items.find((f) => f.concept === 'FOOD' && f.attribute === 'DEPLETED' && f.access === 'ISOLATED'),
  );
  rule('P3', 'SHELTER', sphere, 'Mất chỗ ở nhưng người đã an toàn', get('SHELTER_LOST'), get('PEOPLE_SAFE'));
  rule('P3', 'EVACUATION', null, 'Cần hỗ trợ di dời', get('EVACUATION'));
  rule(
    'P3',
    'SHORT',
    sphere,
    'Thiếu lương thực hoặc chỗ ở',
    items.find((f) => ['FOOD', 'SHELTER'].includes(f.concept) && ['SHORT', 'DEPLETED', 'UNDER_24H'].includes(f.attribute ?? '')),
  );
  if (items.length && items.every((f) => ['HYGIENE', 'HOUSEHOLD'].includes(f.concept) || f.attribute === 'RESERVE'))
    rule('P4', 'RESERVE', sphere, 'Hàng vệ sinh, gia dụng hoặc dự phòng', items[0]);
  if (!hazard && !partialSafety) rule('P4', 'SAFE', null, 'Chưa ghi nhận nguy hiểm hiện tại', get('PEOPLE_SAFE', 'CORRECTION', 'NO_THREAT'));
  const questions: string[] = partialSafety ? [WHO_IS_SAFE_QUESTION] : [];
  if ((wound || injury) && !get('UNRESPONSIVE')) questions.push('Người bị thương còn tỉnh không?');
  if ((wound || injury) && !get('SEVERE_BLEEDING')) questions.push('Có chảy máu nhiều không?');
  if (get('UNRESPONSIVE')) questions.push('Người bị nạn còn thở bình thường không?');
  if (get('ELECTROCUTION') && !get('UNRESPONSIVE')) questions.push('Sau khi bị điện giật, người bị nạn còn tỉnh không?');
  if (wound) questions.push('Vết thương ở vị trí nào?');
  if (trapped) questions.push('Người mắc kẹt còn trả lời được không? Có khói, nước dâng hoặc nguy cơ sập không?');
  // A report that says people are in the house or must be taken out already states occupancy.
  const unknownOccupancy = Boolean((hazard || get('SHELTER_LOST')) && !trapped && !get('OCCUPIED', 'PEOPLE_SAFE', 'EVACUATION'));
  if (unknownOccupancy) questions.push('Có ai trong nhà không?');
  if (relief && (!winner || items.some((f) => !f.attribute || f.attribute === 'UNKNOWN' || f.access === 'UNKNOWN')))
    questions.push('Hàng còn đủ dùng bao lâu? Đường tiếp tế có bị chia cắt không?');
  // The generic question only when nothing at all was reported; otherwise ask only for a fact that is missing.
  if (!winner && !questions.length && !raw.length) questions.push('Có ai bị thương, mắc kẹt hoặc gặp nguy hiểm không?');
  const incompleteSupply =
    relief &&
    (!items.length || items.some((f) => !f.attribute || f.attribute === 'UNKNOWN' || !f.access || f.access === 'UNKNOWN'));
  return { winner, questions, incompleteSupply, unknownOccupancy, partialSafety, hazard: !!hazard };
}
/**
 * Rates the report as written, then reads it again with likely misspellings corrected. The second reading can only
 * raise the suggestion to P1-P3; it never lowers one and never declares a report safe.
 */
export function assess(input: TriageCase, model: Fact[] = []) {
  const written = assessText(input, model);
  const corrected = correctSpelling(input.description ?? '');
  if (!corrected) return written;
  const reread = assessText({ ...input, description: corrected.text, reporter_declared_danger: false });
  const tier = reread.suggested_priority;
  if (!tier || tier === 'P4' || reread.insufficient) return written;
  const current = written.suggested_priority;
  if (current && (current < tier || (current === tier && !written.insufficient))) return written;
  const restore = <T extends { quote: string; access_quote?: string }>(fact: T): T => ({
    ...fact,
    quote: corrected.original(fact.quote),
    ...(fact.access_quote ? { access_quote: corrected.original(fact.access_quote) } : {}),
  });
  const reasons = reread.priority_reasons.map((reason) =>
    reason.replace(/«([^»]*)»/gu, (_match, quote: string) => `«${corrected.original(quote)}»`));
  return {
    ...reread,
    model_priority: written.model_priority,
    matched_rules: [...new Set([...reread.matched_rules, ...written.matched_rules])],
    facts: model,
    keyword_facts: reread.keyword_facts.map(restore),
    keyword_hits: reread.keyword_hits.map(restore),
    priority_reasons: reasons,
    summary: reasons[0] ?? reread.summary,
  };
}
function assessText(input: TriageCase, model: Fact[] = []) {
  // The transition guard must not use structured counts as evidence.
  const { legacy, partialSafety } = classifyScoped({ ...input, children_count: null, elderly_count: null });
  const keywords = keywordFacts(input, legacy);
  const baseline = decide(input, keywords);
  const correction = keywords.filter((f) => f.concept === 'PEOPLE_SAFE');
  const extracted = decide(input, [...model, ...correction]);
  const fallback = TRIAGE_RULES.find((r) => r.id === legacy.rule);
  const old: Rule | undefined = fallback
    ? {
        id: fallback.id,
        tier: fallback.tier,
        source: fallback.source === null ? null : fallback.source
          .split(':')[0]!
          .replace('CDC Field Triage Guidelines (2021)', 'CDC Field Triage'),
        label:
          (
            {
              R00_CORRECTION_RESOLVED: 'Người báo đã xác nhận an toàn',
              R01_MAJOR_HAEMORRHAGE: 'Chảy máu nhiều',
              R10_INJURY_OR_ILLNESS: 'Có dấu hiệu thương tích hoặc bệnh',
              R11_OBSTETRIC: 'Cần xác minh tình trạng sản khoa',
              R14_CUT_OFF_VULNERABLE: 'Có người bị cô lập',
              R20_INFORMATIONAL: 'Thông tin cập nhật',
              R30_SHELTER_DAMAGE: 'Chỗ ở bị hư hại',
              R32_CUT_OFF: 'Đường tiếp cận bị chia cắt',
              R33_EVACUATION_OR_CHECK_REQUEST: 'Cần di dời hoặc kiểm tra',
              R04_TRAPPED_LIVE: 'Có người mắc kẹt',
              R03_PENETRATING: 'Có vết thương xuyên',
              R02_UNRESPONSIVE_OR_BREATHING: 'Bất thường ý thức hoặc hô hấp',
              R05_DROWNING: 'Nguy cơ đuối nước',
              R06_IMMINENT_WATER: 'Nước dâng nguy hiểm',
              R07_ELECTROCUTION: 'Điện giật',
              R12_CRITICAL_SUPPLY_SHORTAGE: 'Thiếu hàng thiết yếu',
              R13_HAZARD_APPROACHING: 'Nguy hiểm đang đến gần',
              R31_SUPPLY_REQUEST: 'Cần tiếp tế',
            } as Record<string, string>
          )[fallback.id] ?? 'Dấu hiệu theo bảng từ khóa',
        match: legacy.concepts.filter((f) => fallback.all.includes(f.concept)),
      }
    : undefined;
  const danger: Rule | undefined = input.reporter_declared_danger
    ? { id: 'DANGER', tier: 'P2', source: null, label: 'Người báo đánh dấu nguy hiểm tính mạng', match: [] }
    : undefined;
  const matches = [extracted.winner, baseline.winner, old, danger]
    .filter((r): r is Rule => !!r)
    // A hazard that is still active outranks "already safe", whichever path said it.
    .filter((r) => !(baseline.hazard && ['SAFE', 'R00_CORRECTION_RESOLVED', 'R20_INFORMATIONAL'].includes(r.id)))
    .sort((a, b) => a.tier.localeCompare(b.tier));
  const best = matches[0];
  const quotes = [...new Set(best?.match.flatMap((f) => [f.quote, f.access_quote].filter(Boolean)) ?? [])];
  const reasons = best ? [best.label + quotes.map((q) => ' «' + q + '»').join('')] : [];
  const questions = [
    ...new Set([
      ...(partialSafety ? [WHO_IS_SAFE_QUESTION] : []),
      ...(model.length ? extracted.questions : []),
      ...(!extracted.winner || baseline.winner ? baseline.questions : []),
      ...(best === old && old ? legacy.questions : []),
      ...(input.reporter_declared_danger && best?.tier !== 'P1' ? ['Nguy hiểm cụ thể hiện tại là gì?'] : []),
    ]),
  ];
  const occupancyKnown = keywords.some((f) => ['OCCUPIED', 'PEOPLE_SAFE', 'EVACUATION'].includes(f.concept)) ||
    model.some((f) => ['OCCUPIED', 'PEOPLE_SAFE', 'EVACUATION'].includes(f.concept));
  if (occupancyKnown) for (let i = questions.length - 1; i >= 0; i--) if (questions[i] === 'Có ai trong nhà không?') questions.splice(i, 1);
  return {
    model_priority: model.length ? (extracted.winner?.tier ?? null) : null,
    insufficient:
      !best ||
      ((partialSafety || extracted.partialSafety) && best.tier !== 'P1') ||
      (baseline.unknownOccupancy && !extracted.winner && best.tier !== 'P1') ||
      (best === danger && !old && !baseline.winner && !extracted.winner) ||
      Boolean(baseline.incompleteSupply && extracted.incompleteSupply),
    policy_version: TRIAGE_POLICY_VERSION,
    keyword_version: legacy.policy_version,
    matched_source: best ? (best === old ? legacy.policy_version : TRIAGE_POLICY_VERSION) : null,
    matched_rules: [...new Set(matches.map((r) => r.id))],
    facts: model,
    keyword_facts: keywords,
    keyword_hits: legacy.concepts,
    priority_score: null,
    suggested_priority: best?.tier ?? null,
    priority_reasons: reasons,
    questions,
    rule_id: best?.id ?? null,
    source: best?.source ?? null,
    summary: reasons[0] ?? 'Chưa đủ dữ kiện để gợi ý mức ưu tiên.',
  };
}
export function caseFor(f: RiskFacts): TriageCase {
  return {
    // Rules run on our own server, so they read the original text; only provider input is masked.
    description: f.description ?? '',
    relief_items_text: isRelief(f) ? f.reliefItemsText ?? '' : '',
    needs_rescue: !!f.needsRescue,
    needs_relief_supplies: !!f.needsReliefSupplies,
    reporter_declared_danger: !!f.reporterDeclaredDanger,
    people_affected: f.peopleAffected ?? null,
    children_count: f.childrenCount ?? null,
    elderly_count: f.elderlyCount ?? null,
  };
}
export const levels = { P1: 'CRITICAL', P2: 'HIGH', P3: 'ELEVATED', P4: 'STANDARD' } as const;
