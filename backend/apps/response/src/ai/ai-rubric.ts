import { P1_MIN_SCORE, type AiAssessmentInput } from './ai-risk';

// Discrete model selections. UNKNOWN is distinct from an explicit zero.
const levels = {
  threat: { '0': 'an toàn', '10': 'nguy cơ nhẹ', '20': 'nguy cơ thương tích', '30': 'nguy cơ cao', '35': 'đe dọa tính mạng trực tiếp' },
  escape: { '0': 'tự thoát an toàn', '5': 'đi lại khó', '10': 'cần hỗ trợ', '15': 'cô lập', '20': 'không còn lối thoát' },
  trend: { '0': 'ổn định hoặc đã giảm', '5': 'đang xấu đi', '10': 'xấu đi nhanh' },
  weather: { '0': 'không liên quan hoặc không cảnh báo', '2': 'WATCH liên quan', '5': 'WARNING hoặc SEVERE liên quan' },
  supplies: { '0': 'đã đủ', '2': 'thiếu một phần', '5': 'hết nhu yếu phẩm thiết yếu' },
};
type Key = keyof typeof levels;
const keys = Object.keys(levels) as Key[];
export const rubricSchema = {
  type: 'OBJECT', required: keys,
  properties: Object.fromEntries(keys.map(key => [key, { type: 'STRING', enum: [...Object.keys(levels[key]), 'UNKNOWN'] }])),
};

export const rubricPrompt = [
  'Tách summary và rubric. Chấm từng mục rubric từ lời gốc, không chấm lại từ summary. Trả điểm dạng chuỗi theo đúng mốc:',
  ...keys.map(key => key + ': ' + Object.entries(levels[key]).map(([score, meaning]) => score + ' = ' + meaning).join(', ')),
  'Thiếu căn cứ, phủ định chưa rõ hoặc mâu thuẫn: UNKNOWN cho mục đó, không tự gán 0. Không có mô tả: tất cả UNKNOWN.',
  `Khó thở, bất tỉnh, mắc kẹt sau sập, trong khói lửa hoặc khi nước dâng và lối thoát đã ngập: threat 35, thuộc P1 (${P1_MIN_SCORE}–100) dù chỉ một người. Cờ nguy hiểm hay yêu cầu cứu hộ riêng lẻ không đủ.`,
  'trend chỉ xét diễn biến thực tế. weather chỉ xét cảnh báo trong alerts liên quan trực tiếp đến tình huống. Không dự báo hoặc stale=true: UNKNOWN. Không suy từ khoảng cách bão.',
  'Nêu căn cứ và điều cần làm rõ trong priority_reasons. Không tự cộng điểm. Hệ thống cộng thêm quy mô và số trẻ cùng người cao tuổi từ biểu mẫu.',
].join('\n');

type Weather = { stale?: boolean; period?: string; alerts?: { level: string }[] };
type Input = { sos?: Partial<AiAssessmentInput>; weather?: Weather | null };

export function gradeRubric(value: unknown, input: Input) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const parts = {} as Record<Key, number | null>;
  for (const key of keys) {
    const selected = raw[key];
    if (selected === 'UNKNOWN') parts[key] = null;
    else if (typeof selected === 'string' && Object.hasOwn(levels[key], selected)) parts[key] = Number(selected);
    else return null;
  }
  const { sos, weather } = input;
  const hasText = Boolean(sos?.description?.trim());
  if (!hasText) for (const key of keys) parts[key] = null;
  if (!weather || weather.stale !== false || weather.period !== 'next_24_hours') parts.weather = null;
  if (parts.weather && !weather?.alerts?.some(alert => parts.weather === 2
    ? alert.level === 'WATCH' : ['WARNING', 'SEVERE'].includes(alert.level))) return null;

  const total = sos?.people_affected;
  const children = sos?.children_count;
  const elderly = sos?.elderly_count;
  const known = (children ?? 0) + (elderly ?? 0);
  const vulnerable = known >= 4 ? 15 : known >= 2 ? 10 : known === 1 ? 5
    : children == null || elderly == null ? null : 0;
  const scale = !total ? null : total <= 2 ? 2 : total <= 5 ? 4 : total <= 10 ? 6 : total <= 20 ? 8 : 10;
  const breakdown = { ...parts, vulnerable, scale };
  const subtotal = Object.values(breakdown).reduce<number>((sum, score) => sum + (score ?? 0), 0);
  // A headcount, a forecast or a report of stability alone cannot establish urgency.
  const supported = [parts.threat, parts.escape, parts.trend, parts.supplies].some(score => score !== null && score > 0)
    || (parts.threat === 0 && parts.escape === 0 && parts.trend === 0);
  const provisional = !supported && (scale !== null || (vulnerable ?? 0) > 0);
  const score = !supported && !provisional ? null : parts.threat === 35 ? Math.max(P1_MIN_SCORE, subtotal) : subtotal;
  return { breakdown, subtotal, score, provisional, partial_counts: children == null || elderly == null };
}
