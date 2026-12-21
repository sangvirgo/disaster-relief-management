import type { GapReasonCode } from './supply-gap.calculator';

// Stable reason codes stored on supply_gap.reason_codes. Clients branch on the code; the Vietnamese copy lives only here.
export const SUPPLY_GAP_REASON_COPY: Record<GapReasonCode, string> = {
  DEMAND_EXCEEDS_SUPPLY: 'Nhu cầu chưa được đáp ứng vượt quá tổng hàng khả dụng và hàng đang về kho này.',
  NO_STOCK_AT_WAREHOUSE: 'Kho này hiện không còn tồn kho khả dụng cho mặt hàng này.',
  NEAR_CAPACITY: 'Hàng còn lại sau khi đáp ứng nhu cầu thấp hơn mức tồn tối thiểu.',
  CAMPAIGN_CONTENTION: 'Nhiều chiến dịch cùng dùng kho này và cùng cần mặt hàng này.',
  BACKUP_STOCK_AVAILABLE: 'Có kho nguồn đủ hàng dư để đáp ứng toàn bộ lượng cần bổ sung.',
  DRIVE_PLEDGE_APPLIED: 'Đã trừ số lượng còn lại của đợt quyên góp đang mở hoặc đã được chấp nhận.',
  MANUAL_PREPARE: 'Người quản lý thêm để chuẩn bị trước; chưa phải thiếu hàng theo nhu cầu.',
};

export interface SupplyGapReasonView {
  code: GapReasonCode;
  message: string;
}

export function supplyGapReasonViews(codes: readonly string[]): SupplyGapReasonView[] {
  return codes
    .filter((code): code is GapReasonCode => Object.hasOwn(SUPPLY_GAP_REASON_COPY, code))
    .map((code) => ({ code, message: SUPPLY_GAP_REASON_COPY[code] }));
}
