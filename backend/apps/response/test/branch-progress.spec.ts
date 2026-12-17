import { branchProgress } from '../src/tracking/branch-progress';

describe('group progress', () => {
  it.each([
    ['RESOLVED', 'IN_PROGRESS', 'Còn cứu trợ', false],
    ['TRIAGED', 'CLOSED', 'Còn cứu hộ', false],
    ['CLOSED', 'RESOLVED', 'Hoàn thành', true],
    ['RESOLVED', 'REJECTED', 'Đã hỗ trợ một phần', false],
    ['CANCELLED', 'CANCELLED', 'Đã hủy', false],
    ['RESOLVING', 'RESOLVING', 'Đang xác nhận kết quả', false],
  ] as const)('%s and %s', (a, b, summary, complete) => {
    expect(branchProgress(a, b)).toMatchObject({ summary, complete });
  });

  it('uses distinct labels even at the same milestone', () => {
    const pair = branchProgress('IN_PROGRESS', 'IN_PROGRESS');
    expect(pair.rescue.label).toBe('Đang cứu hộ');
    expect(pair.relief.label).toBe('Đang giao hàng cứu trợ');
    expect(branchProgress('CLOSED', 'VERIFYING').rescue.label).toBe('Đã cứu hộ xong');
  });
});
