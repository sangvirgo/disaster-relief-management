import { classifyByKeywords, foldVietnamese, queueTieBreakKey, TRIAGE_POLICY_VERSION, TRIAGE_RULES } from '../src/ai/triage-policy';

const rescue = (description: string, extra: Record<string, unknown> = {}) =>
  classifyByKeywords({ description, needs_rescue: true, needs_relief_supplies: false, people_affected: 1, ...extra });
const concepts = (result: ReturnType<typeof classifyByKeywords>) => result.concepts.map(hit => hit.concept);

describe('tiered keyword triage policy (candidate, not wired)', () => {
  it('is versioned data with a published source or none for every rule and no points', () => {
    expect(TRIAGE_POLICY_VERSION).toBe('tiered-keyword-v1');
    expect(TRIAGE_RULES.length).toBeGreaterThan(5);
    for (const rule of TRIAGE_RULES) {
      if (rule.source !== null) expect(rule.source.length).toBeGreaterThan(5);
      expect(['P1', 'P2', 'P3', 'P4']).toContain(rule.tier);
      expect(rule).not.toHaveProperty('points');
    }
  });

  it('rates a gunshot victim bleeding heavily as P1 with verbatim quotes', () => {
    const result = rescue('có người bị súng bắn và đang chảy máu rất nhiều');
    expect(result.priority).toBe('P1');
    expect(result.concepts).toEqual(expect.arrayContaining([
      { concept: 'PENETRATING_INJURY', quote: 'súng bắn' },
      { concept: 'MAJOR_HAEMORRHAGE', quote: 'chảy máu rất nhiều' },
    ]));
  });

  it('handles the same text without diacritics', () => {
    const result = rescue('co nguoi bi sung ban va dang chay mau rat nhieu');
    expect(result.priority).toBe('P1');
    expect(result.concepts).toEqual(expect.arrayContaining([{ concept: 'MAJOR_HAEMORRHAGE', quote: 'chay mau rat nhieu' }]));
  });

  it('rates a roof sheet through the body as P1 and asks Vietnamese follow-up questions', () => {
    const result = rescue('mái tôn xuyên qua người', { people_affected: null });
    expect(result.priority).toBe('P1');
    expect(result.rule).toBe('R03_PENETRATING');
    expect(result.concepts).toEqual([{ concept: 'PENETRATING_INJURY', quote: 'xuyên qua người' }]);
    expect(result.questions).toEqual(expect.arrayContaining([
      'Vết thương ở vị trí nào: đầu, cổ, ngực, bụng hay tay chân?',
      'Nạn nhân còn tỉnh và còn thở bình thường không?',
      'Máu có chảy nhiều hoặc không cầm được không?',
    ]));
    expect(result.questions.every(question => /[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹ]/u.test(question))).toBe(true);
  });

  it('does not treat "không ai bị kẹt" as trapped', () => {
    const result = rescue('Nhà sập một phần nhưng không ai bị kẹt, mọi người đã ra ngoài.');
    expect(concepts(result)).not.toContain('TRAPPED_LIVE');
    expect(result.priority).not.toBe('P1');
    expect(concepts(rescue('khong ai bi ket ca'))).not.toContain('TRAPPED_LIVE');
  });

  it('still detects trapped people when nothing negates it', () => {
    expect(rescue('2 cụ già kẹt trên tầng 2 chưa thoát ra được').priority).toBe('P1');
    expect(rescue('Bố tôi bị đè, cứu với').priority).toBe('P1');
  });

  it('applies negation and later corrections', () => {
    expect(concepts(rescue('Bé đã hết chảy máu, không cần cứu hộ nữa'))).not.toContain('INJURY_OR_ILLNESS');
    expect(rescue('Bé đã hết chảy máu, bác sĩ đã băng xong, không cần cứu hộ nữa').priority).toBe('P4');
    expect(rescue('Không ai khó thở, chỉ hỏi khi nào đội tới').priority).toBe('P4');
    // A life threat reported after "an toàn" is not overridden.
    expect(rescue('Cả nhà đã an toàn nhưng giờ ông bị bất tỉnh').priority).toBe('P1');
  });

  it('does not confuse "để" with "đè"', () => {
    expect(rescue('Em hỏi có thể gửi ảnh nhà bị hư hại để làm hồ sơ không?').priority).toBe('P4');
  });

  it('orders relief needs as Sphere does (medicine before food before shelter)', () => {
    const relief = (description: string, items: string) =>
      classifyByKeywords({ description, relief_items_text: items, needs_rescue: false, needs_relief_supplies: true, people_affected: 3 }).priority;
    expect(relief('Bà hết thuốc huyết áp 3 ngày', 'Thuốc huyết áp')).toBe('P2');
    expect(relief('Nhà hết gạo, chưa tới mức đói', 'Gạo')).toBe('P3');
    expect(relief('Cần chăn cho 3 người', 'Chăn')).toBe('P3');
    expect(relief('Có người cho rồi nên không cần nữa', 'Không còn cần')).toBe('P4');
  });

  it('abstains with questions when the text supports no level', () => {
    const result = rescue('cứu với', { people_affected: null });
    expect(result.priority).toBeNull();
    expect(result.questions.length).toBeGreaterThan(0);
  });

  it('never lets people counts decide the tier', () => {
    const one = rescue('Nhà bị tốc mái', { people_affected: 1, children_count: 0 });
    const many = rescue('Nhà bị tốc mái', { people_affected: 40, children_count: 10, elderly_count: 5 });
    expect(one.priority).toBe(many.priority);
    expect(queueTieBreakKey({ people_affected: 40, children_count: 10, elderly_count: 5 })).toEqual([15, 40]);
  });

  it('ignores the declared-danger tick as evidence but asks about it', () => {
    const result = classifyByKeywords({ description: 'Nhà bị tốc mái', needs_rescue: true, reporter_declared_danger: true, people_affected: 2 });
    expect(result.priority).toBe('P3');
    expect(result.questions).toContain('Bạn đã đánh dấu có nguy hiểm tính mạng: nguy hiểm cụ thể là gì?');
  });

  it('folds Vietnamese text and keeps an index map to the original', () => {
    const folded = foldVietnamese('Đang  CHẢY máu');
    expect(folded.text).toBe('dang chay mau');
    expect(folded.map).toHaveLength(folded.text.length);
  });
});
