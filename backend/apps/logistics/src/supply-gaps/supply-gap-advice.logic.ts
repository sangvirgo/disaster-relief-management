import type { GeminiJsonSchema } from '@c48/technical/ai/gemini-json-client';

/** At most one screen of advice; also keeps the local fallback model's answer short. */
export const ADVICE_MAX_GAPS = 5;
const ADVICE_MAX_PREPARE = 3;
const REASON_MAX = 240;

export type AdviceAction = 'OPEN_DRIVE' | 'USE_BACKUP' | 'MONITOR';
export type AdviceSource = 'GEMINI' | 'OLLAMA' | 'RULES';

export interface GapFact {
  ref: string;
  item: string;
  unit: string;
  severity: 'RED' | 'YELLOW';
  shortage: string;
  free_stock: string;
  pledged: string;
  estimated_extra_need: string;
  backup_has_stock: boolean;
  issued_last_30_days: string;
  days_of_stock: number | null;
  region: string;
  area_hazards: readonly string[];
  flood_season_now_or_soon: boolean;
  forecast_24h: { rain_24h_mm: number; max_gust_kmh: number; alerts: readonly string[] } | null;
}

export interface AdviceInput {
  gaps: readonly GapFact[];
  weather_warnings: readonly string[];
  /** Catalog item names the model may suggest preparing. */
  catalog: readonly string[];
}

export interface Advice {
  rows: { ref: string; action: AdviceAction; reason: string }[];
  prepare: string[];
}

/** The action the stock rules alone would take. */
export function ruleAction(gap: GapFact): AdviceAction {
  if (gap.severity !== 'RED') return 'MONITOR';
  return gap.backup_has_stock ? 'USE_BACKUP' : 'OPEN_DRIVE';
}

function ruleReason(gap: GapFact): string {
  const action = ruleAction(gap);
  if (action === 'MONITOR') return 'Nhu cầu đã gần bằng nguồn hàng, chưa thiếu.';
  return action === 'USE_BACKUP' ? 'Đang thiếu và kho dự phòng đủ hàng bù.' : 'Đang thiếu và không có kho dự phòng đủ hàng.';
}

export function ruleAdvice(input: AdviceInput): Advice {
  return { rows: input.gaps.map((gap) => ({ ref: gap.ref, action: ruleAction(gap), reason: ruleReason(gap) })), prepare: [] };
}

export function adviceSchema(input: AdviceInput, withPrepare: boolean): GeminiJsonSchema {
  const rows = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        ref: { type: 'STRING', enum: input.gaps.map((gap) => gap.ref) },
        action: { type: 'STRING', enum: ['OPEN_DRIVE', 'USE_BACKUP', 'MONITOR'] },
        reason: { type: 'STRING' },
      },
      required: ['ref', 'action', 'reason'],
    },
  };
  const prepare = { type: 'ARRAY', items: { type: 'STRING', enum: [...input.catalog] } };
  return withPrepare
    ? { type: 'OBJECT', properties: { rows, prepare }, required: ['rows', 'prepare'] }
    : { type: 'OBJECT', properties: { rows }, required: ['rows'] };
}

export function geminiAdvicePrompt(input: AdviceInput): string {
  return [
    'Bạn tư vấn người quản lý kho cứu trợ. Chỉ gợi ý; con người quyết định.',
    '- rows: mỗi mục thiếu hàng đúng một dòng, xếp món cần xử lý gấp nhất lên đầu (hàng thiết yếu cho sinh tồn, thiếu nhiều, đang mùa lũ, có cảnh báo thời tiết, sắp hết).',
    '- action: USE_BACKUP chỉ khi backup_has_stock=true; OPEN_DRIVE khi đang thiếu mà không có kho bù; MONITOR khi chưa thiếu thật (YELLOW).',
    '- reason: một câu tiếng Việt có dấu, dưới 200 ký tự, chỉ dựa trên dữ liệu đã cho. Không ghi con số hay số lượng.',
    `- prepare: tối đa ${ADVICE_MAX_PREPARE} mặt hàng trong catalog, chưa có trong danh sách thiếu, nên chuẩn bị thêm nếu đang mùa lũ hoặc có cảnh báo thời tiết; không thì để rỗng.`,
    '- Mùa lũ và vùng hay chịu thiên tai là dữ liệu tham chiếu; forecast_24h là dự báo mô hình. Không khẳng định sẽ có bão hay lũ.',
    `Dữ liệu (JSON): ${JSON.stringify(input)}`,
  ].join('\n');
}

/** Short on purpose: the small local model degrades with long rule lists. */
export function ollamaAdvicePrompt(input: AdviceInput): string {
  const gaps = input.gaps.map(({ ref, item, severity, backup_has_stock }) => ({ ref, item, severity, backup_has_stock }));
  return [
    'Trả JSON tiếng Việt có dấu. Mỗi mục một dòng, món thiết yếu xếp trước.',
    'action: USE_BACKUP nếu backup_has_stock true; MONITOR nếu severity YELLOW; còn lại OPEN_DRIVE.',
    'reason: một câu rất ngắn, không ghi số.',
    `Mục thiếu: ${JSON.stringify(gaps)}`,
  ].join('\n');
}

/**
 * Accepts only known refs and catalog names. An action the stock facts contradict, or a reason with figures (the model
 * must not state quantities), falls back to the rule for that row; gaps the model skipped are appended. Returns null
 * when nothing usable came back, so the caller tries the next provider.
 */
export function parseAdvice(value: unknown, input: AdviceInput): Advice | null {
  const record = value && typeof value === 'object' ? value as { rows?: unknown; prepare?: unknown } : {};
  if (!Array.isArray(record.rows)) return null;
  const pending = new Map(input.gaps.map((gap) => [gap.ref, gap]));
  const rows: Advice['rows'] = [];
  for (const entry of record.rows as Array<Record<string, unknown> | null>) {
    const gap = pending.get(String(entry?.ref));
    if (!gap) continue;
    const action = entry!.action;
    const reason = typeof entry!.reason === 'string' ? entry!.reason.trim() : '';
    const consistent = action === ruleAction(gap) || (gap.severity === 'RED' && (action === 'OPEN_DRIVE' || (action === 'USE_BACKUP' && gap.backup_has_stock)));
    const readable = reason.length >= 10 && reason.length <= REASON_MAX && !/\d/u.test(reason) && /[đĐ]|[̀-̣]/u.test(reason.normalize('NFD'));
    if (!consistent) continue;
    pending.delete(gap.ref);
    rows.push({ ref: gap.ref, action: action as AdviceAction, reason: readable ? reason : ruleReason(gap) });
  }
  if (!rows.length) return null;
  for (const gap of pending.values()) rows.push({ ref: gap.ref, action: ruleAction(gap), reason: ruleReason(gap) });
  const listed = new Set(input.gaps.map((gap) => gap.item));
  const prepare = Array.isArray(record.prepare)
    ? [...new Set(record.prepare.filter((name): name is string => typeof name === 'string' && input.catalog.includes(name) && !listed.has(name)))]
    : [];
  return { rows, prepare: prepare.slice(0, ADVICE_MAX_PREPARE) };
}
