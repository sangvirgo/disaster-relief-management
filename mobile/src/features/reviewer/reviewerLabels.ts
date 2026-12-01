import { THEME } from '../../constants/theme';
import {
  DonationDeliveryStatus,
  ReceiptLineFlag,
  ReceiptReviewDecision,
} from '../../types/api';

export interface StatusMeta {
  label: string;
  color: string;
  bg: string;
}

export const DELIVERY_STATUS_META: Record<DonationDeliveryStatus, StatusMeta> = {
  DECLARED: {
    label: 'Chờ tiếp nhận',
    color: THEME.colors.primary.main,
    bg: THEME.colors.primary.bg,
  },
  COUNTING: {
    label: 'Đang kiểm đếm',
    color: THEME.colors.warning.dark,
    bg: THEME.colors.warning.bg,
  },
  PENDING_REVIEW: {
    label: 'Chờ duyệt độc lập',
    color: '#7C3AED',
    bg: '#F3E8FF',
  },
  APPROVED: {
    label: 'Đã duyệt · Chờ ghi sổ',
    color: '#0F766E',
    bg: '#CCFBF1',
  },
  POSTED: {
    label: 'Đã ghi sổ kho',
    color: THEME.colors.success.dark,
    bg: THEME.colors.success.bg,
  },
  REJECTED: {
    label: 'Đã từ chối',
    color: THEME.colors.emergency.main,
    bg: THEME.colors.emergency.bg,
  },
  CANCELLED: {
    label: 'Đã hủy',
    color: THEME.colors.text.secondary,
    bg: THEME.colors.surface.background,
  },
};

export const REVIEW_DECISION_META: Record<ReceiptReviewDecision, StatusMeta> = {
  APPROVE: {
    label: 'Đã duyệt kiểm đếm',
    color: THEME.colors.success.dark,
    bg: THEME.colors.success.bg,
  },
  REJECT: {
    label: 'Từ chối biên nhận',
    color: THEME.colors.emergency.main,
    bg: THEME.colors.emergency.bg,
  },
  REQUEST_RECOUNT: {
    label: 'Yêu cầu kiểm đếm lại',
    color: THEME.colors.warning.dark,
    bg: THEME.colors.warning.bg,
  },
};

export const RECEIPT_FLAG_LABELS: Record<ReceiptLineFlag, { label: string; color: string; bg: string }> = {
  MATCH: { label: 'Khớp bản khai', color: THEME.colors.success.dark, bg: THEME.colors.success.bg },
  SHORT: { label: 'Thiếu so với khai báo', color: THEME.colors.warning.dark, bg: THEME.colors.warning.bg },
  OVER: { label: 'Thừa so với khai báo', color: THEME.colors.primary.main, bg: THEME.colors.primary.bg },
  UNEXPECTED_ITEM: { label: 'Ngoài bản khai', color: '#7C3AED', bg: '#F3E8FF' },
  UNIT_OR_SCALE_ERROR: { label: 'Sai đơn vị/thập phân', color: THEME.colors.emergency.main, bg: THEME.colors.emergency.bg },
  EXPIRING_SOON: { label: 'Sắp hết hạn', color: THEME.colors.emergency.main, bg: THEME.colors.emergency.bg },
};

export function getDeliveryStatusMeta(status?: string): StatusMeta {
  if (status && status in DELIVERY_STATUS_META) {
    return DELIVERY_STATUS_META[status as DonationDeliveryStatus];
  }
  return {
    label: status || 'Không rõ',
    color: THEME.colors.text.secondary,
    bg: THEME.colors.surface.background,
  };
}

export function formatViDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDecimalInput(value?: string | number | null): string {
  if (value === null || value === undefined || value === '') return '0';
  const text = String(value).trim();
  if (!text) return '0';
  if (!text.includes('.')) return text;
  const trimmed = text.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed || '0';
}

export function parseNonNegativeDecimal(value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export function decimalScale(value: string): number {
  const trimmed = value.trim().replace(',', '.');
  const dot = trimmed.indexOf('.');
  if (dot < 0) return 0;
  return trimmed.slice(dot + 1).replace(/0+$/, '').length;
}
