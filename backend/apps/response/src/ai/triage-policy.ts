/**
 * Candidate tiered keyword triage policy (offline evaluation only; NOT wired into the app).
 *
 * Design: an ordered decision table. Concepts are detected in the citizen's text (Vietnamese, with or
 * without diacritics, negation-aware), each with a verbatim quote. Rules are evaluated top to bottom and
 * the FIRST matching rule decides the suggested priority. There are no additive points and no numeric
 * thresholds. People counts never decide the tier; they are only a tie-break key inside a queue.
 * A declared-danger tick is unverified and is not evidence by itself (it only adds a follow-up question).
 *
 * This keyword table is the fallback for an LLM fact extractor (LLM quotes facts, the same table decides).
 * The output is a suggestion for a coordinator; it never prioritises or dispatches automatically.
 */

export const TRIAGE_POLICY_VERSION = 'tiered-keyword-v1';

export type TriagePriority = 'P1' | 'P2' | 'P3' | 'P4';

export interface TriageCase {
  description?: string | null;
  relief_items_text?: string | null;
  needs_rescue?: boolean | null;
  needs_relief_supplies?: boolean | null;
  people_affected?: number | null;
  children_count?: number | null;
  elderly_count?: number | null;
  reporter_declared_danger?: boolean | number | null;
}

export interface TriageConceptHit {
  concept: string;
  quote: string;
}

export interface TriageResult {
  policy_version: string;
  priority: TriagePriority | null;
  rule: string | null;
  concepts: TriageConceptHit[];
  questions: string[];
}

/**
 * How a match can be negated by the words right before it in the same clause.
 * - SIGN: "không", "chưa", "chẳng", "hết", "đã hết", "không còn", "ngừng" (e.g. "đã hết chảy máu").
 * - STATE: "không", "chưa", "chẳng" only ("hết" is part of a shortage term, e.g. "hết thuốc").
 * - NONE: never negated (the term already contains its own polarity, e.g. "không thở").
 */
type Negation = 'SIGN' | 'STATE' | 'NONE';
type Scope = 'TEXT' | 'RELIEF_ITEMS';

interface ConceptDef {
  id: string;
  negation: Negation;
  /** TEXT: description + relief items text. RELIEF_ITEMS: relief items text, or description for a relief-only case. */
  scope: Scope;
  /** Regex sources over folded text (lowercase, no diacritics, đ→d, single spaces). */
  patterns: string[];
}

export const TRIAGE_CONCEPTS: readonly ConceptDef[] = [
  // --- P1 life-threat signs ---
  { id: 'MAJOR_HAEMORRHAGE', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`(?:chay mau|mau chay|ra mau|mat mau|chay mau me)(?: (?:rat|qua|cuc ky|rat la|dang|van|nhu))* (?:nhieu|o at|khong (?:cam|ngung|dung|het)(?: duoc)?|lenh lang|xoi xa|tum tua)`,
    String.raw`mat (?:rat )?nhieu mau`, String.raw`khong cam (?:duoc )?mau`, String.raw`be mau`,
  ] },
  { id: 'UNRESPONSIVE_OR_BREATHING', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`bat tinh`, String.raw`ngat xiu`, String.raw`hon me`, String.raw`lo mo`, String.raw`lu lan`,
    String.raw`khong (?:con )?tho(?: duoc)?`, String.raw`ngung tho`, String.raw`tho khong (?:duoc|noi)`,
    String.raw`kho tho`, String.raw`ngat tho`, String.raw`ngat khoi`, String.raw`tho kho khe`, String.raw`tho doc`,
    String.raw`tim tai`, String.raw`moi tim`, String.raw`tim moi(?! cach)`, String.raw`khong noi gi nua`,
    String.raw`khong (?:con )?phan ung`, String.raw`noi khong ro`, String.raw`roi im`, String.raw`im lim`,
  ] },
  { id: 'PENETRATING_INJURY', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`sung ban`, String.raw`bi ban`, String.raw`trung dan`, String.raw`dan ban`,
    String.raw`dao dam`, String.raw`bi dam(?! (?:nuoc|mua))`, String.raw`dam xuyen`,
    String.raw`xuyen qua (?:nguoi|nguc|bung|co|dau|lung|than|be|bung)`, String.raw`xuyen (?:vao )?(?:nguoi|nguc|bung|co|dau)`,
    String.raw`(?:cam|ghim|dam) (?:sau )?vao (?:nguoi|nguc|bung|co|dau|lung)`,
  ] },
  { id: 'TRAPPED_LIVE', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`mac ket(?! xe)`, String.raw`bi ket(?! xe)`, String.raw`ket (?:trong|tren|duoi|lai|nua nguoi|o|giua)`,
    String.raw`bi vui`, String.raw`vui lap`, String.raw`bi chon vui`, String.raw`bi (?:\w+ ){0,2}de (?:len|tren|trung|nat|bep|chat|kin)`, String.raw`bi (?:\w+ ){0,2}de(?=\s*(?:[,.;!?]|$))`,
    String.raw`de (?:len|tren|trung) (?:nguoi|chan|tay|than|lung|ong|ba|bo|me|con|em|anh|chi|chong|vo)`,
    String.raw`(?:khong|chua) (?:the )?thoat ra(?: duoc)?`, String.raw`khong ra duoc`, String.raw`chan loi ra`,
    String.raw`keu cuu (?:duoi|trong|ben duoi)`,
  ] },
  { id: 'DROWNING_OR_SWEPT', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`duoi nuoc`, String.raw`bi (?:nuoc )?cuon`, String.raw`cuon troi`, String.raw`nuoc cuon`, String.raw`dang troi`,
    String.raw`roi xuong (?:song|suoi|ho|nuoc|dong nuoc|cong|muong)`,
  ] },
  { id: 'IMMINENT_WATER', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`sat mai`, String.raw`toi mai`, String.raw`(?:leo )?len mai`, String.raw`tren mai`, String.raw`ngap mai`,
    String.raw`ngap (?:qua |toi |den )?(?:dau|co|nguc)`, String.raw`nuoc (?:van |dang )?len tung (?:phut|gio)`,
    String.raw`nuoc (?:\w+ )?(?:dang|len) (?:rat |qua )?nhanh`,
  ] },
  { id: 'ELECTROCUTION', negation: 'SIGN', scope: 'TEXT', patterns: [String.raw`dien giat`, String.raw`bi giat(?: dien)?`, String.raw`giat dien`] },
  // --- P4 correction / resolution (a later statement overrides earlier information) ---
  { id: 'RESOLVED_OR_SAFE', negation: 'STATE', scope: 'TEXT', patterns: [
    String.raw`(?:da|deu|van|duoc) an toan`, String.raw`an toan roi`, String.raw`khong can (?:\w+ ){0,3}nua`,
    String.raw`khong con can`, String.raw`huy yeu cau`, String.raw`da duoc (?:\w+ ){0,4}(?:don|cuu|dua di|tiep te)`,
    String.raw`co nguoi cho roi`, String.raw`khong can (?:cuu ho|ho tro|giup)`,
  ] },
  // --- P2 serious risk within hours ---
  { id: 'INJURY_OR_ILLNESS', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`bi thuong`, String.raw`chay mau`, String.raw`gay (?:chan|tay|xuong|co|lung)`, String.raw`bi bong`, String.raw`bong nang`,
    String.raw`vet thuong`, String.raw`te nga`, String.raw`bi nga`, String.raw`nga (?:xuong|tu)`, String.raw`xuyen qua (?:chan|tay|dui|ban chan|ban tay)`,
    String.raw`dau bung`, String.raw`sot cao`, String.raw`choang`, String.raw`hoa mat`, String.raw`run(?: ray| nguoi)?`,
    String.raw`met la`, String.raw`phu nang`, String.raw`tieu duong`, String.raw`huyet ap`, String.raw`suy than`, String.raw`chay than`,
    String.raw`hen suyen`, String.raw`bi hen`,
  ] },
  { id: 'OBSTETRIC', negation: 'STATE', scope: 'TEXT', patterns: [
    String.raw`chuyen da`, String.raw`vo oi`, String.raw`sap sinh`, String.raw`de non`, String.raw`mang thai`, String.raw`co thai`,
    String.raw`san phu`, String.raw`ba bau`, String.raw`(?:bau|thai) \d+ thang`,
  ] },
  { id: 'CRITICAL_SUPPLY_SHORTAGE', negation: 'STATE', scope: 'TEXT', patterns: [
    String.raw`(?:het|khong con|thieu|sap het|can gap)(?: \w+){0,2} (?:thuoc|insulin|dich loc|nuoc uong|nuoc sach|sua)`,
    String.raw`(?:thuoc|insulin|nuoc uong|nuoc sach|sua)(?: \w+){0,3} (?:da |sap )?het`,
    String.raw`khong co nuoc (?:uong|sach)`,
  ] },
  { id: 'HAZARD_APPROACHING', negation: 'SIGN', scope: 'TEXT', patterns: [
    String.raw`nuoc (?:lu )?(?:dang |van )?(?:len|dang)`, String.raw`nuoc (?:da )?(?:toi|den) (?:them|san|cua|nha)`,
    String.raw`bi nuoc vao`, String.raw`nuoc (?:tran )?vao (?:nha|tang|phong)`, String.raw`vet nut`, String.raw`nut (?:lon|toac)`,
    String.raw`sat lo`, String.raw`(?:dang )?lun`, String.raw`lo sap`, String.raw`nguy co sap`,
    String.raw`lua (?:\w+ ){0,2}(?:ve|sang|toi) (?:phia )?(?:nha|cho)`, String.raw`chay (?:o )?nha ben`, String.raw`thoi lua`,
  ] },
  { id: 'CUT_OFF', negation: 'STATE', scope: 'TEXT', patterns: [
    String.raw`(?:bi )?co lap`, String.raw`xe (?:cap cuu )?khong (?:vao|toi|den|qua) duoc`,
    String.raw`khong (?:mua|ra|di|den) (?:\w+ ){0,2}duoc`, String.raw`duong (?:\w+ ){0,3}(?:ngap|sat|dut|chia cat)`,
  ] },
  { id: 'VULNERABLE_WORDS', negation: 'NONE', scope: 'TEXT', patterns: [
    String.raw`cu gia`, String.raw`ong cu`, String.raw`ba cu`, String.raw`\d+ tuoi`, String.raw`tre (?:nho|em|so sinh)`, String.raw`chau nho`,
    String.raw`em be`, String.raw`be (?:nho|\d+)`, String.raw`nguoi benh`, String.raw`khuyet tat`, String.raw`liet`,
  ] },
  // --- P4 informational ---
  { id: 'INFORMATIONAL', negation: 'NONE', scope: 'TEXT', patterns: [
    String.raw`cho (?:em|toi|minh|chau|con) hoi`, String.raw`(?:em|toi|minh|chau) (?:muon )?hoi`, String.raw`hoi (?:quy trinh|cach|tinh hinh)`,
    String.raw`gui thu`, String.raw`thu nghiem`, String.raw`bo sung thong tin`, String.raw`cap nhat`, String.raw`chia se`,
    String.raw`thong xe`, String.raw`tinh nguyen`, String.raw`dang ky`, String.raw`cam on`, String.raw`hoan toan binh thuong`,
    String.raw`nho bao`, String.raw`chi hoi`, String.raw`khi nao (?:\w+ ){0,3}(?:toi|den)`,
  ] },
  // --- P3 help needed, no immediate risk ---
  { id: 'SHELTER_DAMAGE', negation: 'STATE', scope: 'TEXT', patterns: [
    String.raw`hu hai`, String.raw`toc mai`, String.raw`bay mai`, String.raw`bat noc`, String.raw`sap (?:mot phan|tuong|mai)`,
    String.raw`nha (?:bi )?(?:hong|sap|ngap|dot)`, String.raw`ngap (?:nha|het|tang)`, String.raw`do nat`,
  ] },
  { id: 'SUPPLY_REQUEST', negation: 'STATE', scope: 'RELIEF_ITEMS', patterns: [
    String.raw`gao`, String.raw`mi (?:goi|tom)`, String.raw`luong thuc`, String.raw`thuc pham`, String.raw`do an`, String.raw`thuc an`,
    String.raw`nuoc(?: uong| sach| dong (?:chai|thung))?`, String.raw`thuoc`, String.raw`sua`,
    String.raw`chan(?: am| men| bong)?`, String.raw`men`, String.raw`leu`, String.raw`bat che`, String.raw`ao (?:mua|am)`, String.raw`tam lop`,
    String.raw`xa phong`, String.raw`khau trang`, String.raw`sat khuan`, String.raw`bang ve sinh`, String.raw`kem danh rang`, String.raw`ta giay`,
  ] },
  { id: 'EVACUATION_OR_CHECK_REQUEST', negation: 'STATE', scope: 'TEXT', patterns: [
    String.raw`dua (?:\w+ ){0,3}(?:ra|den|sang|toi|len) (?:cho|noi) cao`, String.raw`so tan`, String.raw`di doi`, String.raw`can xuong`,
    String.raw`gieng`, String.raw`nguon nuoc`, String.raw`nho cu nguoi`, String.raw`kiem tra`,
    String.raw`can (?:ho tro|giup|nguoi)`, String.raw`xin (?:ho tro|giup)`,
  ] },
];

export interface TriageRule {
  id: string;
  tier: TriagePriority;
  /** All listed concepts must be present (AND). */
  all: string[];
  /** Rule applies only if no P1 concept is quoted AFTER the matched concept (later correction wins). */
  unlessLaterLifeThreat?: boolean;
  source: string;
}

const P1_CONCEPTS = ['MAJOR_HAEMORRHAGE', 'UNRESPONSIVE_OR_BREATHING', 'PENETRATING_INJURY', 'TRAPPED_LIVE', 'DROWNING_OR_SWEPT', 'IMMINENT_WATER', 'ELECTROCUTION'];

/** Ordered decision table: the first rule whose concepts are all present decides. */
export const TRIAGE_RULES: readonly TriageRule[] = [
  { id: 'R00_CORRECTION_RESOLVED', tier: 'P4', all: ['RESOLVED_OR_SAFE'], unlessLaterLifeThreat: true,
    source: 'Protocol §2: a later correction overrides earlier information; already safe or needs nothing is P4.' },
  { id: 'R01_MAJOR_HAEMORRHAGE', tier: 'P1', all: ['MAJOR_HAEMORRHAGE'], source: 'SALT / MUCC: uncontrolled major haemorrhage is a life threat.' },
  { id: 'R02_UNRESPONSIVE_OR_BREATHING', tier: 'P1', all: ['UNRESPONSIVE_OR_BREATHING'], source: 'SALT / MUCC: unresponsive, not breathing or respiratory distress.' },
  { id: 'R03_PENETRATING', tier: 'P1', all: ['PENETRATING_INJURY'], source: 'CDC Field Triage Guidelines (2021): penetrating injury to head, neck or torso is highest risk.' },
  { id: 'R04_TRAPPED_LIVE', tier: 'P1', all: ['TRAPPED_LIVE'], source: 'INSARAG Guidelines: confirmed live trapped victims are the first priority.' },
  { id: 'R05_DROWNING', tier: 'P1', all: ['DROWNING_OR_SWEPT'], source: 'Protocol §2 / INSARAG: people drowning or swept away, not yet safe.' },
  { id: 'R06_IMMINENT_WATER', tier: 'P1', all: ['IMMINENT_WATER'], source: 'Protocol §2 / INSARAG: people cut off by water at roof or chest level, not yet safe.' },
  { id: 'R07_ELECTROCUTION', tier: 'P1', all: ['ELECTROCUTION'], source: 'Protocol §2: electrocution is an ongoing threat to life.' },
  { id: 'R10_INJURY_OR_ILLNESS', tier: 'P2', all: ['INJURY_OR_ILLNESS'], source: 'Protocol §2 P2: injured but stable or chronically ill, serious risk within hours.' },
  { id: 'R11_OBSTETRIC', tier: 'P2', all: ['OBSTETRIC'], source: 'Protocol §2 P2: pregnant people at risk within hours.' },
  { id: 'R12_CRITICAL_SUPPLY_SHORTAGE', tier: 'P2', all: ['CRITICAL_SUPPLY_SHORTAGE'], source: 'Sphere Handbook: water, essential medicine and infant food come before food, shelter and hygiene.' },
  { id: 'R13_HAZARD_APPROACHING', tier: 'P2', all: ['HAZARD_APPROACHING'], source: 'Protocol §2 P2: hazard approaching a known location.' },
  { id: 'R14_CUT_OFF_VULNERABLE', tier: 'P2', all: ['CUT_OFF', 'VULNERABLE_PRESENT'], source: 'Protocol §2 P2: vulnerable people cut off from access.' },
  { id: 'R20_INFORMATIONAL', tier: 'P4', all: ['INFORMATIONAL'], source: 'Protocol §2 P4: information, follow-up, status question, offer or test.' },
  { id: 'R30_SHELTER_DAMAGE', tier: 'P3', all: ['SHELTER_DAMAGE'], source: 'Sphere Handbook: shelter after life-saving water, health and food needs.' },
  { id: 'R31_SUPPLY_REQUEST', tier: 'P3', all: ['SUPPLY_REQUEST'], source: 'Sphere Handbook: food, shelter and hygiene needs without stated health risk.' },
  { id: 'R32_CUT_OFF', tier: 'P3', all: ['CUT_OFF'], source: 'Protocol §2 P3: help needed, no immediate risk to life.' },
  { id: 'R33_EVACUATION_OR_CHECK', tier: 'P3', all: ['EVACUATION_OR_CHECK_REQUEST'], source: 'Protocol §2 P3: help needed, stable situation.' },
];

interface Folded { text: string; map: number[] }

/** Lowercase, strip Vietnamese diacritics (đ→d), collapse spaces; keeps an index map to the original. */
export function foldVietnamese(input: string): Folded {
  let text = '';
  const map: number[] = [];
  let lastSpace = true;
  for (let index = 0; index < input.length; index++) {
    const char = input[index]!;
    let folded = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
    if (/\s/u.test(folded)) folded = ' ';
    for (const piece of folded) {
      if (piece === ' ' && lastSpace) continue;
      text += piece;
      map.push(index);
      lastSpace = piece === ' ';
    }
  }
  return { text, map };
}

const SIGN_NEGATOR = /(?:^|\s)(?:khong|chua|chang|ko|k|het|da het|ngung|khong con|khong he)(?: (?:co|ai|nguoi|nao|bi|con|ca|deu|he|may|ai bi|co ai|co nguoi))*\s*$/u;
const STATE_NEGATOR = /(?:^|\s)(?:khong|chua|chang|ko|k|khong he)(?: (?:co|ai|nguoi|nao|bi|con|ca|deu|he|may|ai bi|co ai|co nguoi))*\s*$/u;
const CLAUSE_BREAK = /[.,;!?:\n]| nhung | ma | tuy nhien /gu;

function isNegated(folded: string, start: number, negation: Negation): boolean {
  if (negation === 'NONE') return false;
  let clauseStart = 0;
  for (const match of folded.slice(0, start).matchAll(CLAUSE_BREAK)) clauseStart = match.index + match[0].length;
  const before = folded.slice(clauseStart, start).trimEnd();
  return (negation === 'SIGN' ? SIGN_NEGATOR : STATE_NEGATOR).test(before);
}

interface Hit { concept: string; quote: string; position: number }

const compiled = new Map(TRIAGE_CONCEPTS.map(concept => [concept.id,
  concept.patterns.map(pattern => new RegExp(String.raw`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, 'gu'))]));

function findConcept(concept: ConceptDef, source: string, offset: number): Hit | null {
  const folded = foldVietnamese(source);
  let best: Hit | null = null;
  for (const regex of compiled.get(concept.id) ?? []) {
    regex.lastIndex = 0;
    for (const match of folded.text.matchAll(regex)) {
      if (isNegated(folded.text, match.index, concept.negation)) continue;
      const from = folded.map[match.index]!;
      const to = folded.map[match.index + match[0].length - 1]! + 1;
      const hit = { concept: concept.id, quote: source.slice(from, to), position: offset + match.index };
      // Keep the latest unnegated mention (later statements override earlier ones).
      if (!best || hit.position > best.position) best = hit;
    }
  }
  return best;
}

function count(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Tie-break key inside one priority queue (more vulnerable people, then more people first). Never decides P. */
export function queueTieBreakKey(input: TriageCase): [number, number] {
  return [count(input.children_count) + count(input.elderly_count), count(input.people_affected)];
}

export function classifyByKeywords(input: TriageCase): TriageResult {
  const description = input.description ?? '';
  const items = input.relief_items_text ?? '';
  const reliefOnly = input.needs_relief_supplies === true && input.needs_rescue !== true;
  const text = items ? `${description}\n${items}` : description;
  const reliefSource = items || (reliefOnly ? description : '');
  const hits = new Map<string, Hit>();
  for (const concept of TRIAGE_CONCEPTS) {
    const source = concept.scope === 'TEXT' ? text : reliefSource;
    if (!source.trim()) continue;
    const hit = findConcept(concept, source, concept.scope === 'TEXT' ? 0 : items ? description.length + 1 : 0);
    if (hit) hits.set(concept.id, hit);
  }
  const vulnerableByCount = count(input.children_count) > 0 || count(input.elderly_count) > 0;
  if (vulnerableByCount || hits.has('VULNERABLE_WORDS')) {
    hits.set('VULNERABLE_PRESENT', hits.get('VULNERABLE_WORDS') ?? { concept: 'VULNERABLE_PRESENT', quote: '', position: -1 });
  }
  const lastLifeThreat = Math.max(-1, ...P1_CONCEPTS.map(id => hits.get(id)?.position ?? -1));
  let decided: TriageRule | null = null;
  for (const rule of TRIAGE_RULES) {
    if (!rule.all.every(id => hits.has(id))) continue;
    if (rule.unlessLaterLifeThreat && rule.all.some(id => lastLifeThreat > hits.get(id)!.position)) continue;
    decided = rule;
    break;
  }
  const concepts = [...hits.values()]
    .filter(hit => hit.quote && hit.concept !== 'VULNERABLE_WORDS')
    .sort((left, right) => left.position - right.position)
    .map(({ concept, quote }) => ({ concept, quote }));
  if (hits.has('VULNERABLE_WORDS')) concepts.push({ concept: 'VULNERABLE_PRESENT', quote: hits.get('VULNERABLE_WORDS')!.quote });
  return {
    policy_version: TRIAGE_POLICY_VERSION,
    priority: decided?.tier ?? null,
    rule: decided?.id ?? null,
    concepts,
    questions: followUpQuestions(input, hits, decided),
  };
}

function followUpQuestions(input: TriageCase, hits: Map<string, Hit>, rule: TriageRule | null): string[] {
  const questions: string[] = [];
  const has = (id: string) => hits.has(id);
  if (rule === null) {
    questions.push('Hiện tại có ai bị thương, mắc kẹt, khó thở hoặc đang gặp nguy hiểm không?');
    questions.push('Bạn cần đội cứu hộ đến hay cần hàng cứu trợ (nước, thuốc, lương thực)?');
  }
  if (has('PENETRATING_INJURY')) {
    questions.push('Vết thương ở vị trí nào: đầu, cổ, ngực, bụng hay tay chân?');
    questions.push('Nạn nhân còn tỉnh và còn thở bình thường không?');
    if (!has('MAJOR_HAEMORRHAGE')) questions.push('Máu có chảy nhiều hoặc không cầm được không?');
  }
  if (has('MAJOR_HAEMORRHAGE') && !has('PENETRATING_INJURY')) questions.push('Đã ép chặt hoặc băng cầm máu được chưa? Nạn nhân còn tỉnh không?');
  if (has('TRAPPED_LIVE')) questions.push('Có bao nhiêu người đang mắc kẹt, họ còn tỉnh và trả lời được không?');
  if (has('IMMINENT_WATER') || has('DROWNING_OR_SWEPT')) questions.push('Nước đang ở mức nào và mọi người đã lên được chỗ cao chưa?');
  if (rule?.id === 'R10_INJURY_OR_ILLNESS' && !has('MAJOR_HAEMORRHAGE')) questions.push('Người bị thương hoặc bị bệnh còn tỉnh không, có khó thở hay chảy máu nhiều không?');
  if (rule?.tier !== 'P1' && Boolean(input.reporter_declared_danger)) questions.push('Bạn đã đánh dấu có nguy hiểm tính mạng: nguy hiểm cụ thể là gì?');
  if (rule?.tier !== 'P4' && input.people_affected == null) questions.push('Có bao nhiêu người cần hỗ trợ, trong đó có trẻ em hoặc người cao tuổi không?');
  return questions;
}
