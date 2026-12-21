// Archived rubric for regression tests of historical snapshots. Never sent to providers.
import { P1_MIN_SCORE, P2_MIN_SCORE, type AiAssessmentInput } from './ai-risk';

// Project-specific weights, not a validated emergency triage scale.
const weights = { severity: 30, exposure: 20, coping_loss: 15, escalation: 15, vulnerable: 15, scale: 5 };
const graded = ['severity', 'exposure', 'coping_loss', 'trend'] as const;
const levels = ['0', '25', '50', '75', '100', 'UNKNOWN'];
const contexts = ['SITE_ONLY', 'PERSON', 'IMMEDIATE', 'SAFE', 'UNKNOWN'];
const alerts = ['HEAVY_RAIN', 'STRONG_WIND', 'THUNDERSTORM'];
export const rubricSchema = {
  type: 'OBJECT', required: ['person_evidence', 'context', ...graded, 'forecast'],
  properties: {
    person_evidence: { type: 'STRING' },
    context: { type: 'STRING', enum: contexts },
    ...Object.fromEntries(graded.map(key => [key, { type: 'STRING', enum: levels }])),
    forecast: { type: 'STRING', enum: ['UNKNOWN', 'NONE', ...alerts] },
  },
};

export const rubricPrompt = [
  'Tách tóm tắt và đánh giá. Chấm trực tiếp lời gốc theo tình trạng mới nhất sau đính chính. Không chấm theo tên sự cố, số vật bị hỏng hoặc yêu cầu chọn mức.',
  'person_evidence: sao chép nguyên văn một cụm liên tiếp ngắn từ description mô tả người ở đâu, triệu chứng hoặc khả năng tự thoát. Không dùng số đếm, địa chỉ hay mô tả đồ vật làm bằng chứng. Không có câu về người thì trả chuỗi rỗng và không chọn PERSON.',
  'Trước khi chấm, phân loại context từ câu về CON NGƯỜI trong mô tả, không dùng biểu mẫu hay thời tiết để suy ra có người tại chỗ.',
  'SITE_ONLY nếu hiện trường có thiệt hại hoặc mối nguy cụ thể nhưng chưa rõ ai ở đó. BẮT BUỘC chấm severity theo hậu quả tiềm tàng của mối nguy, kể cả khi KHÔNG có dự báo. Chỉ exposure và coping_loss bắt buộc UNKNOWN. Nếu không có cả mối nguy cụ thể thì context UNKNOWN.',
  'Khi chỉ tả hiện trường, so tác động có thể gây ra với người nếu có người ở đó. Hư hại thẩm mỹ hoặc đã khắc phục khác với kết cấu mất ổn định có thể gây chấn thương nặng. Với nguồn nguy hiểm còn tồn tại, xét cơ chế gây hại và tác động của cảnh báo liên quan. Không đoán số nạn nhân.',
  'Phân biệt mức 50 (chỉ có thể bị thương nhẹ) và 75 (có cơ chế gây thương tích nặng, chẳng hạn vật nặng không còn điểm tựa, hạ tầng mất ổn định). Nếu người đã an toàn hoặc chỉ còn hư hại bề mặt, không lấy cảnh báo để tăng điểm. Chỉ chọn cảnh báo có liên hệ rõ với nguồn nguy hiểm còn tồn tại.',
  'Tách hai câu hỏi: nếu có người tại vị trí đó, nguồn nguy hiểm có thể gây hậu quả gì? Đó là severity. Có ai thật sự đang ở đó? Đó là exposure. Một sự cố đã xảy ra không chứng minh đang xấu đi.',
  'Không suy ai ở trong nhà từ địa chỉ hay ngôi kể. Trường hợp chỉ tả hư hại, trong lý do nêu hậu quả CÓ THỂ xảy ra và cần xác minh vị trí người. Không thêm cả câu phủ định về một sự kiện không được nhắc trong lời gốc.',
  'SAFE khi tất cả đã ra nơi an toàn và không còn nguy cơ sức khỏe. IMMEDIATE nếu có người đang bị đe dọa tính mạng trực tiếp. PERSON nếu có thông tin về người đang bị ảnh hưởng. UNKNOWN nếu không rõ tình huống.',
  'Phân biệt PHƠI NHIỄM CAO và NGUY KỊCH: ở gần nguồn nguy hiểm, còn di chuyển được và cần hỗ trợ, chưa kể biến cố đang đe dọa trực tiếp thì chọn PERSON, exposure 75, coping_loss 50. Nguy cơ có thể xảy ra trong tương lai không đủ chọn IMMEDIATE.',
  'IMMEDIATE phải dựa trên tác động nguy kịch ĐANG xảy ra với người hoặc người không còn cách thoát khi hiểm họa đang diễn tiến. Phải nêu căn cứ đó trong lý do. Không tự quy nguyên nhân thiệt hại cho thời tiết.',
  'Mỗi mục chọn chuỗi 0, 25, 50, 75, 100 tương ứng không, thấp, vừa, cao, rất cao. Thiếu bằng chứng chọn UNKNOWN, khác 0. Mô tả trống hoặc chỉ có địa chỉ thì tất cả UNKNOWN.',
  'severity: mức hậu quả hiện có hoặc có thể xảy ra với người nếu tiếp xúc. 0 đã an toàn, 25 nhẹ, 50 có khả năng bị thương nhẹ, 75 có thể bị thương nặng, 100 có nguy cơ tử vong. Chấm theo hậu quả có thể xảy ra nếu tiếp xúc, không giảm severity lần nữa chỉ vì chưa biết vị trí người. Khi có nhiều nguy cơ gây thương tích nặng đồng thời và chưa xác nhận an toàn, đánh giá hậu quả tiềm tàng ở mức nghiêm trọng hoặc rất cao dù chưa biết ai đang ở đó. Không dùng dự báo làm căn cứ tăng severity.',
  'exposure: mức con người thực sự tiếp xúc. 0 đã ra khỏi vùng nguy hiểm, 25 có che chắn, 50 ở trong khu vực, 75 ở gần nguồn nguy hiểm đang tồn tại, 100 đang chịu đe dọa tính mạng trực tiếp. Nếu chỉ tả hiện trường, không biết ai còn ở đó thì UNKNOWN. Địa chỉ, số người, ô cứu hộ và cờ nguy hiểm không chứng minh tiếp xúc.',
  'coping_loss: mức mất khả năng tự bảo vệ. 0 tự đến nơi an toàn, 25 hạn chế nhẹ, 50 cần giúp một phần, 75 rất khó tự thoát, 100 không thể tự thoát. Không suy kẹt hoặc mất lối ra chỉ từ thiệt hại tài sản.',
  'trend: chỉ xét diễn biến thực tế trong lời kể. 0 ổn định hoặc giảm, 25 xấu nhẹ, 50 xấu dần, 75 xấu nhanh, 100 đang mất kiểm soát. Không lấy dự báo làm quan sát.',
  'forecast: chọn đúng một mã trong weather.alerts liên quan nhất khi điều kiện dự báo làm tăng nguy cơ cho ca này. NONE nếu không liên quan, UNKNOWN nếu thiếu dự báo hoặc stale=true. Không tự cộng điểm.',
  `Đe dọa tính mạng trực tiếp đang xảy ra với người (như bất tỉnh, khó thở, kẹt dưới đống đổ nát hoặc kẹt khi nước dâng và lối thoát đã ngập): luôn chọn IMMEDIATE, severity và exposure cùng 100, thuộc P1 (${P1_MIN_SCORE}–100). Phân biệt chưa rõ triệu chứng với đang có triệu chứng.`,
  'Nếu mọi người đã đến nơi an toàn, không còn ai phơi nhiễm hay có thương tích, chấm nguy cơ đối với người hiện tại bằng 0, không cộng thiệt hại cũ. Nêu căn cứ và điều cần xác minh bằng tiếng Việt. Không suy đoán thương tích, nguyên nhân hoặc tình trạng điện. Trong phần giải thích không chép mã tiếng Anh.',
].join('\n');

type Weather = { stale?: boolean; period?: string; alerts?: { code: string; level: string }[] };
type Input = { sos?: Partial<AiAssessmentInput>; weather?: Weather | null };

export function gradeRubric(value: unknown, { sos, weather }: Input) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const hasText = Boolean(sos?.description?.trim());
  if (typeof raw.context !== 'string' || !contexts.includes(raw.context)) return null;
  let context = hasText ? raw.context : 'UNKNOWN';
  const parts = {} as Record<typeof graded[number], number | null>;
  for (const key of graded) {
    const selected = raw[key];
    if (typeof selected !== 'string' || !levels.includes(selected)) return null;
    parts[key] = !hasText || selected === 'UNKNOWN' ? null : Number(selected);
  }
  // Require textual support before treating a form headcount as evidence of exposure.
  const quote = typeof raw.person_evidence === 'string' ? raw.person_evidence : '';
  const grounded = containsEvidence(sos?.description ?? '', quote);
  if (context === 'PERSON' && !grounded) {
    context = parts.severity === null ? 'UNKNOWN' : 'SITE_ONLY';
  }
  // Do not silently turn two explicit noncritical ratings into two maximal ratings.
  const conflictingUrgency = context === 'IMMEDIATE' && parts.severity !== null && parts.severity < 100 &&
    parts.exposure !== null && parts.exposure < 100;
  if (context === 'SITE_ONLY' && parts.severity === null) return null;
  if (context === 'SITE_ONLY' || context === 'UNKNOWN') {
    parts.exposure = null;
    parts.coping_loss = null;
  } else if (context === 'SAFE') {
    if (Object.values(parts).some(rating => rating !== null && rating > 0)) return null;
    parts.severity = parts.exposure = parts.coping_loss = parts.trend = 0;
  } else if (context === 'IMMEDIATE') {
    if (parts.severity === 0 || parts.exposure === 0) return null;
    if (!conflictingUrgency) parts.severity = parts.exposure = 100;
  }
  const code = raw.forecast;
  if (typeof code !== 'string' || !rubricSchema.properties.forecast.enum.includes(code)) return null;
  let forecast: number | null = null;
  if (hasText && weather?.stale === false && weather.period === 'next_24_hours' && code !== 'UNKNOWN') {
    if (code === 'NONE') forecast = 0;
    else {
      const alert = weather.alerts?.find(item => item.code === code);
      if (!alert) return null;
      if (alert.level === 'WATCH') forecast = 50;
      else if (alert.level === 'WARNING') forecast = 75;
      else if (alert.level === 'SEVERE') forecast = 100;
      else return null;
    }
  }

  const total = sos?.people_affected;
  const children = sos?.children_count;
  const elderly = sos?.elderly_count;
  const known = (children ?? 0) + (elderly ?? 0);
  const vulnerable = known > 0 ? Math.min(known, 4) * 25 : children == null || elderly == null ? null : 0;
  const scale = !total ? null : total <= 2 ? 25 : total <= 5 ? 50 : total <= 10 ? 75 : 100;
  const { severity, exposure, coping_loss, trend } = parts;
  const safe = context === 'SAFE' || (exposure === 0 && severity === 0);
  // Without evidence of exposure, a forecast alone cannot outweigh the potential
  // harm at the site. Preserve the original alert and never cap an observed trend.
  const siteOnly = context === 'SITE_ONLY' && severity !== null;
  const applicableForecast = siteOnly && forecast !== null ? Math.min(severity, forecast) : forecast;
  const escalation = safe ? 0 : trend === null && applicableForecast === null ? null :
    Math.max(trend ?? 0, applicableForecast ?? 0);
  const ratings = { severity, exposure, coping_loss, escalation, vulnerable, scale };
  const breakdown = {} as Record<keyof typeof weights, number | null>;
  for (const key of Object.keys(weights) as (keyof typeof weights)[]) {
    const rating = ratings[key];
    breakdown[key] = rating === null ? null : weights[key] * rating / 100;
  }
  const subtotal = Object.values(breakdown).reduce<number>((sum, points) => sum + (points ?? 0), 0);
  const evidence = safe || [severity, exposure, coping_loss, trend].some(x => x !== null && x > 0);
  const provisional = conflictingUrgency || (context === 'IMMEDIATE' && !grounded) || exposure === null || !evidence;
  const critical = severity === 100 && exposure === 100;
  // For site-only reports, use the exposure budget to prioritize verification
  // without asserting anyone is present. Compare the two estimates, never add them.
  const verification = siteOnly
    ? ((weights.severity + weights.exposure) * severity + weights.escalation * (escalation ?? 0)) / 100
    : null;
  // Sensitivity check: one adjacent severity rating under a corroborating
  // deterioration signal. Only flag P2 for verification, never impute exposure.
  const estimate = Math.max(subtotal, verification ?? 0);
  const nextSeverity = siteOnly ? Math.min(100, severity + 25) : null;
  const upper = nextSeverity !== null && escalation !== null && escalation >= 50
    ? ((weights.severity + weights.exposure) * nextSeverity + weights.escalation * escalation) / 100 : null;
  const borderline = Math.round(estimate) < P2_MIN_SCORE && upper !== null && Math.round(upper) >= P2_MIN_SCORE;
  const floor = critical ? P1_MIN_SCORE : borderline ? P2_MIN_SCORE : 0;
  const score = !evidence && scale === null && !known ? null : Math.max(floor, Math.round(estimate));
  // Conflicting claims of immediate danger must not turn into a routine suggestion.
  if (conflictingUrgency && (score === null || score < P2_MIN_SCORE)) return null;
  return { context, conflictingUrgency, breakdown, subtotal, verification, upper, borderline, score, provisional: provisional && score !== null,
    partial_counts: children == null || elderly == null, forecast, applicableForecast, trend };
}

function containsEvidence(description: string, quote: string): boolean {
  if (!quote || quote.length > 300) return false;
  const normalize = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const phrase = normalize(quote);
  return phrase.includes(' ') && /\p{L}/u.test(phrase) && (' ' + normalize(description) + ' ').includes(' ' + phrase + ' ');
}
