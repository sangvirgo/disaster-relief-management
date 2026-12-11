import assert from 'node:assert/strict';
import test from 'node:test';
import { missionSelectionReason } from '../src/features/coordinator/dispatchSelection.ts';

test('keeps a typed choice reason and suppresses the historical generated choices', () => {
  assert.equal(missionSelectionReason('Có xuồng phù hợp với đoạn đường ngập.'), 'Có xuồng phù hợp với đoạn đường ngập.');
  for (const reason of [
    'Điều phối viên chủ động chọn đội Đội 2 thay cho đội được gợi ý.',
    'Điều phối viên chọn đội cho nhiệm vụ nhiều điểm.',
    'Điều phối viên đã liên hệ đầu mối; đội ở gần khu vực và nhận hỗ trợ.',
    'Hệ thống tự giao đội phù hợp nhì (71 điểm) sau khi đội trước từ chối hoặc không hoàn thành.',
    'Điều phối viên giao đội phù hợp nhì (— điểm) sau khi đội trước từ chối hoặc không hoàn thành.',
    ' ',
  ]) assert.equal(missionSelectionReason(reason), undefined);
});
