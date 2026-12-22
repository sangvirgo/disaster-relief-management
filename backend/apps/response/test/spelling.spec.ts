import { correctSpelling, locateQuote } from '../src/ai/spelling';
import { assess, validatedFacts } from '../src/ai/tiered-v2';

const rescue = (description: string) => assess({ description, needs_rescue: true });

describe('misspelled SOS reports', () => {
  it.each([
    ['co ng bi chay mau nhiu', 'P1'],
    ['có ngừi bị chảy máo nhìu', 'P1'],
    ['nhà xập còn ngừi mắt kẹt', 'P1'],
    ['chồng tôi bất tỉn rồi', 'P1'],
    ['nguwowif nhaf bij khos thowr', 'P1'],
    ['con tôi bị điện dật', 'P1'],
    ['chảy máu nhiềuuuu', 'P1'],
    ['nc dang len rat nhanh', 'P1'],
  ])('rates "%s" as %s and quotes the original words', (description, priority) => {
    const result = rescue(description);
    expect(result.suggested_priority).toBe(priority);
    expect(result.insufficient).toBe(false);
    for (const [, quote] of result.priority_reasons[0]!.matchAll(/«([^»]*)»/gu)) expect(description).toContain(quote);
    for (const fact of result.keyword_facts) expect(description).toContain(fact.quote);
  });

  it.each(['Tôi bị mất máy điện thoại, cần hỗ trợ', 'Nhà xập xệ lâu năm, cần kiểm tra', 'Cho em hỏi tình hình đường hôm nay', 'Có 5 kg gạo ở nhà',
    'Điện rất yếu, không bắt tín hiệu được', 'Đường dây điện đặt sát nhà', 'Mái ngói trong hẻm bị thủng'])(
    'does not invent a life threat in "%s"', (description) => expect(rescue(description).suggested_priority).not.toBe('P1'));

  it('never lowers a priority and never declares a report safe', () => {
    expect(rescue('Chảy máu nhiều, hok sao đâu').suggested_priority).toBe('P1');
    expect(rescue('đã đc cứu rồi').suggested_priority).not.toBe('P4');
    expect(assess({ description: 'co ng o day', needs_rescue: true, reporter_declared_danger: true }).suggested_priority).toBe('P2');
  });

  it('keeps a misspelled negation', () => {
    expect(rescue('hok có ai bị mắt kẹt').suggested_priority).not.toBe('P1');
    expect(rescue('ko ai bị chảy máo nhìu').suggested_priority).not.toBe('P1');
  });

  it('does not touch a correctly written report', () => {
    expect(correctSpelling('Nhà tôi bị sập, còn hai người mắc kẹt bên trong.')).toBeNull();
  });
});

describe('model quotes', () => {
  const description = 'có ngừi bị chảy máo nhìu, ko có ai kẹt, 3 ngừi ở nhà';
  it('accepts a quote whose spelling the model corrected and stores the original words', () => {
    const facts = validatedFacts({ facts: [{ concept: 'SEVERE_BLEEDING', quote: 'chảy máu nhiều' }] }, { description })!;
    expect(facts).toMatchObject([{ concept: 'SEVERE_BLEEDING', quote: 'chảy máo nhìu' }]);
    expect(assess({ description }, facts).suggested_priority).toBe('P1');
  });
  it('still rejects words, numbers and polarity that are not in the report', () => {
    for (const quote of ['nhà bị cháy lớn', '5 người ở nhà', 'có người chảy máu ít', 'có ai kẹt trong nhà', 'chưa có ai kẹt'])
      expect(locateQuote(description, quote)).toBeNull();
  });
  it('still drops a negated danger', () => {
    expect(validatedFacts({ facts: [{ concept: 'TRAPPED', quote: 'có ai kẹt', attribute: 'LIVE' }] }, { description })).toEqual([]);
  });
});
