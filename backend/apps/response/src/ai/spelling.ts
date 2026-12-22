import { foldVietnamese } from './triage-policy';

/** A corrected reading of a report. `original()` turns a quote from it back into the words the reporter typed. */
export interface CorrectedText { text: string; original(quote: string): string }
interface Word { start: number; end: number; plain: string; fixed: string }

const NEGATIONS = new Set(['khong', 'chua', 'chang', 'het', 'ngung']);
const syllable = /^(?:ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdghklmnprstvx])?[aeiouy]{1,3}(?:ng|nh|ch|[cmnpt])?$/u;

// Whole words, without diacritics. Only forms with one plausible meaning in a report are listed.
const words: Record<string, string> = {
  ng: 'nguoi', ngui: 'nguoi', nhiu: 'nhieu', nhju: 'nhieu',
  ko: 'khong', hok: 'khong', hk: 'khong', khg: 'khong', kh: 'khong', khog: 'khong',
  dc: 'duoc', nc: 'nuoc', nuok: 'nuoc',
  xat: 'sat', kiu: 'cuu', kuu: 'cuu', ciu: 'cuu', kec: 'ket', zang: 'dang',
};
// Words that are ordinary Vietnamese on their own and count as a misspelling only beside the given word.
const pairs: Array<[left: string, right: string, fixedLeft: string, fixedRight: string]> = [
  ['(?:nha|tuong|cau|do|bi|dang|sap)', 'xap(?! (?:xe|xi))', '', 'sap'], ['xap', '(?:nha|tuong|cau|ham)', 'sap', ''],
  ['(?:chay|tray|chai)', '(?:mau|mao|mauu|mou)', 'chay', 'mau'], ['(?:ra|mat|nhieu)', '(?:mao|mou)', '', 'mau'],
  ['(?:mat|mac|mak|mach)', '(?:ket|kep)', 'mac', 'ket'], ['bi', 'kec', 'bi', 'ket'],
  ['bat', '(?:tin|tih)(?! hieu)', 'bat', 'tinh'], ['(?:ngat|ngac)', '(?:xiu|siu|sui)', 'ngat', 'xiu'],
  ['(?:duoi|dui|duoy)', 'nuoc', 'duoi', 'nuoc'], ['(?:cuon|cun)', '(?:troi|choi)', 'cuon', 'troi'],
  ['dien', '(?:dat|giut|giuc)', 'dien', 'giat'],
  ['sat', '(?:no|lo)', 'sat', 'lo'], ['nuoc', 'giang', 'nuoc', 'dang'],
  ['bi', '(?:thuon|thuog)', 'bi', 'thuong'],
];
const compiledPairs = pairs.map(([left, right, a, b]) => [new RegExp(`^${left}$`, 'u'), new RegExp(`^${right}(?: |$)`, 'u'), a, b] as const);

/** "nhiềuuuu" → "nhieu", and raw Telex keys typed without an input method: "nguwowif" → "nguoi", "maus" → "mau". */
function fixKeystrokes(plain: string): string {
  const calm = plain.replace(/([a-z])\1{2,}/gu, (_run, letter: string, at: number) =>
    letter === 'u' && at > 0 && !/[aeiouy]/u.test(plain[at - 1]!) ? 'uu' : letter);
  if (syllable.test(calm) && !/aa|ee|oo/u.test(calm)) return calm;
  const telex = calm.replace(/^dd/u, 'd').replace(/aa/gu, 'a').replace(/ee/gu, 'e').replace(/oo/gu, 'o')
    .replace(/([aou])w/gu, '$1').replace(/(?<=[aeiouy].*)[sfrxj]/gu, '');
  return syllable.test(telex) ? telex : calm;
}

function readWords(source: string): Word[] {
  const list = [...source.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((match) => {
    const plain = foldVietnamese(match[0]).text;
    const typed = fixKeystrokes(plain);
    return { start: match.index, end: match.index + match[0].length, plain, fixed: Object.hasOwn(words, typed) ? words[typed]! : typed };
  });
  for (let index = 1; index < list.length; index++) {
    const left = list[index - 1]!, right = list[index]!;
    if (/[^\s]/u.test(source.slice(left.end, right.start))) continue;
    // "diện đặt" and "điện đất" are not "điện dật": only a plain d is a misspelled gi.
    if (left.plain === 'dien' && /^đ/iu.test(source.slice(right.start))) continue;
    const next = list[index + 1]?.plain ?? '';
    const pair = compiledPairs.find(([a, b]) => a.test(left.fixed) && b.test(`${right.fixed} ${next}`));
    if (!pair) continue;
    if (pair[2]) left.fixed = pair[2];
    if (pair[3]) right.fixed = pair[3];
  }
  return list;
}

/** Null when nothing looks misspelled, so a correctly written report is never read twice. */
export function correctSpelling(source: string): CorrectedText | null {
  const changed = readWords(source).filter((word) => word.fixed !== word.plain);
  if (!changed.length) return null;
  let text = '';
  const from: number[] = [], to: number[] = [];
  const copy = (start: number, end: number) => {
    for (let index = start; index < end; index++) { text += source[index]; from.push(index); to.push(index + 1); }
  };
  let done = 0;
  for (const word of changed) {
    copy(done, word.start);
    for (const letter of word.fixed) { text += letter; from.push(word.start); to.push(word.end); }
    done = word.end;
  }
  copy(done, source.length);
  return {
    text,
    original(quote) {
      const at = quote ? text.lastIndexOf(quote) : -1;
      return at < 0 ? quote : source.slice(from[at], to[at + quote.length - 1]);
    },
  };
}

function oneEditApart(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  let endLeft = left.length, endRight = right.length;
  while (endLeft > start && endRight > start && left[endLeft - 1] === right[endRight - 1]) { endLeft--; endRight--; }
  return endLeft - start <= 1 && endRight - start <= 1;
}

/**
 * Finds a quote in the report and returns the reporter's own words, or null. A model often corrects spelling while
 * quoting; that is accepted. Every word must be present in order: at most one word in three may differ, by one letter,
 * and never a number, a negation or a short word.
 */
export function locateQuote(source: string, quote: string): string | null {
  if (source.includes(quote)) return quote;
  const wanted = readWords(quote).map((word) => word.fixed);
  const list = readWords(source);
  if (!wanted.length || wanted.join('').length < 4) return null;
  let best: { start: number; end: number; differences: number } | null = null;
  for (let at = 0; at + wanted.length <= list.length; at++) {
    let differences = 0;
    const fits = wanted.every((word, offset) => {
      const found = list[at + offset]!.fixed;
      if (found === word) return true;
      if (Math.min(word.length, found.length) < 4 || /\d/u.test(word + found) || NEGATIONS.has(word) || NEGATIONS.has(found)) return false;
      differences++;
      return oneEditApart(word, found);
    });
    if (!fits || differences > Math.floor(wanted.length / 3)) continue;
    // Later statements override earlier ones, as in the rule table.
    if (!best || differences <= best.differences) best = { start: list[at]!.start, end: list[at + wanted.length - 1]!.end, differences };
  }
  return best && source.slice(best.start, best.end);
}
