import { classifyByKeywords, foldVietnamese, type TriageCase, type TriageResult } from './triage-policy';

/** Whom a safety phrase covers. Only ALL may clear a danger stated before it. */
export type SafetyScope = 'ALL' | 'SOME' | 'NOT_A_REPORT';

export const WHO_IS_SAFE_QUESTION = 'Ai đã an toàn, còn ai đang gặp nguy hiểm không?';

const breaks = /[.,;!?:\n]|(?<!\p{L})(?:nhưng|nhung|còn|tuy nhiên)(?!\p{L})/giu;
// Bare kinship words need their diacritics ("bo", "ba" are ambiguous); without diacritics a possessive is required.
const people = /(?<!\p{L})(?:(vợ|chồng|bố|cha|mẹ|má|ông|bà(?! con)|cháu|bé|hàng xóm|hang xom)|(vo|chong|bo|cha|me|ma|ong|ba|chau|be|con|anh|chị|chi|em)(?= (?:tôi|toi|tui|mình|minh|em|trai|gái|gai)(?!\p{L}))|(\d+|một|hai|ba|bốn|năm|mot|bon|nam) (?:người|nguoi))(?!\p{L})/giu;
const dangers = ['MAJOR_HAEMORRHAGE', 'UNRESPONSIVE_OR_BREATHING', 'PENETRATING_INJURY', 'TRAPPED_LIVE', 'DROWNING_OR_SWEPT',
  'IMMINENT_WATER', 'ELECTROCUTION', 'INJURY_OR_ILLNESS', 'OBSTETRIC', 'HAZARD_APPROACHING'];

const mentioned = (text: string) => new Set([...text.matchAll(people)].map((match) => foldVietnamese(match[0]).text));

const question = /\b(?:hoi|gui thu|thu nghiem|bo sung thong tin|thong xe|tinh nguyen|dang ky|hoan toan binh thuong|khi nao (?:\w+ ){0,3}(?:toi|den))\b/u;
// Matched without diacritics, so words like "đội"/"đói" and "thường"/"thương" need a neighbour. Deliberately broad: one alarming word is enough to stop a question from being read as "no danger".
const alarm = /\b(?:chim|lat|chay|khoi|ngap|lu|con bao|mua bao|ket|nguy|chet|mat tich|(?:bi|di) lac|mau|tho|dau (?:nguc|bung|dau|don|qua|du doi)|om|benh|sot|co giat|dot quy|meo|liet|ngat|xiu|(?:bat|khong|chua) tinh|(?:bi|vet|chan) thuong|thuong tich|gay|bong|dien giat|sap|sat|lo (?:dat|nui)|vui|troi|cuon|roi xuong|nuoc len|nuoc dang|co lap|cuu|gap|khan cap|(?:bi|dang|dang bi) doi|doi (?:bung|qua|la)|khat|het|bi de|chuyen da|sinh con|bau)\b/u;
const harmless = /\b(?:cuu ho|cuu tro|sau (?:mua |con )?(?:lu|bao)|cau lac bo|tinh hinh|tinh nguyen|quoc lo|nho bao|bao cho|cho em|de (?:cac|biet|xem|lam|dang ky|gui))\b/gu;

/** A pure question or service message. Thanks and greetings alone never qualify. */
export function isPlainQuestion(text: string): boolean {
  const plain = foldVietnamese(text).text;
  return question.test(plain) && !alarm.test(plain.replace(harmless, ' '));
}

/** Reads the clause around the phrase and compares the people named there with the people named elsewhere. */
export function safetyScope(source: string, start: number, length: number): SafetyScope {
  const text = source.normalize('NFC') === source ? source : source.normalize('NFC');
  let from = 0;
  let to = text.length;
  for (const match of text.matchAll(breaks)) {
    const end = match.index + match[0].length;
    if (end <= start) from = end;
    else if (match.index >= start + length) { to = match.index; break; }
  }
  const clause = text.slice(from, to);
  const plain = foldVietnamese(clause).text;
  if (/\b(?:lam sao|the nao|de (?:duoc )?an toan|(?:chua|khong) (?:duoc )?an toan|mong|cau mong)\b/u.test(plain)) return 'NOT_A_REPORT';
  if (/\bkhong (?:con )?can\b/u.test(plain) && /\b(?:luong thuc|thuc pham|do an|gao|mi|nuoc|thuoc|sua|chan|hang)\b/u.test(plain)) return 'NOT_A_REPORT';
  if (/\b(?:tru|ngoai tru|nguoi khac|con lai)\b/u.test(plain)) return 'SOME';
  if (/\b(?:moi nguoi|tat ca|ai cung)\b/u.test(plain)) return 'ALL';
  const elsewhere = mentioned(`${text.slice(0, from)} | ${text.slice(to)}`);
  if (/\b(?:ca nha|gia dinh|chung toi)\b/u.test(plain)) return elsewhere.has('hang xom') ? 'SOME' : 'ALL';
  const here = mentioned(clause);
  // "Bố tôi bị kẹt, giờ đã được cứu ra": a clause without a subject continues the only person named before.
  if (!here.size) return elsewhere.size > 1 || (elsewhere.size === 1 && /\b(?:cho )(?:toi|minh)\b/u.test(plain)) ? 'SOME' : 'ALL';
  return [...elsewhere].every((person) => here.has(person)) ? 'ALL' : 'SOME';
}

/**
 * Keyword table with two corrections: a safety phrase counts only when it covers everyone and nothing dangerous follows,
 * and courtesy or question words count as "no danger" only in a plain question without any alarming word.
 * The frozen table itself (method M1 of the evaluation) is unchanged.
 */
export function classifyScoped(input: TriageCase): { legacy: TriageResult; partialSafety: boolean } {
  const original = input.description ?? '';
  let description = original;
  let partialSafety = false;
  const classify = () => classifyByKeywords({ ...input, description });
  const blank = (from: number, to: number) => { description = description.slice(0, from) + '|'.repeat(to - from) + description.slice(to); };
  let legacy = classify();
  const plainQuestion = isPlainQuestion(original);
  for (let step = 0; step < 20; step++) {
    const courtesy = !plainQuestion && legacy.concepts.find((hit) => hit.concept === 'INFORMATIONAL' && description.includes(hit.quote));
    if (courtesy) {
      const at = description.lastIndexOf(courtesy.quote);
      blank(at, at + courtesy.quote.length);
      legacy = classify();
      continue;
    }
    const safe = legacy.concepts.find((hit) => hit.concept === 'RESOLVED_OR_SAFE' && description.includes(hit.quote));
    if (!safe) break;
    const at = description.lastIndexOf(safe.quote);
    const end = at + safe.quote.length;
    const scope = safetyScope(original, at, safe.quote.length);
    const threats = legacy.concepts.filter((hit) => dangers.includes(hit.concept));
    if (scope === 'ALL') {
      if (!threats.some((hit) => description.lastIndexOf(hit.quote) > at)) break;
      blank(0, end); // Everyone was safe, then something new happened: only the later part decides.
    } else {
      if (scope === 'NOT_A_REPORT' && !threats.length) break;
      partialSafety ||= scope === 'SOME';
      blank(at, end);
    }
    legacy = classify();
  }
  return { legacy, partialSafety };
}
