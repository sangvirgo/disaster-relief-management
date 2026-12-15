import { useEffect, useId, useRef, useState } from 'react';

export type DateRangeValue = { from: string; to: string };

export function filterDayIso(day: string, after = false): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, month! - 1, date! + (after ? 1 : 0)).toISOString();
}

type Props = {
  value: DateRangeValue;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onChange: (value: DateRangeValue) => void;
};

const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function dayValue(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateFromValue(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year!, month! - 1, day!);
  return date.getFullYear() === year && date.getMonth() === month! - 1 && date.getDate() === day ? date : null;
}

function displayDate(value: string): string {
  const date = dateFromValue(value);
  return date ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date) : value;
}

function sameMonth(date: Date, month: Date): boolean {
  return date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
}

export function AuditDateRangePicker({ value, disabled = false, invalid = false, describedBy, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [selectingEnd, setSelectingEnd] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const calendarId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const monthStart = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  const gridStart = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1 - ((monthStart.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, index) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index));
  const monthLabel = new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric' }).format(viewMonth);

  function openCalendar() {
    if (disabled) return;
    const selectedStart = dateFromValue(value.from);
    const month = selectedStart ?? new Date();
    setViewMonth(new Date(month.getFullYear(), month.getMonth(), 1));
    setSelectingEnd(false);
    setOpen((current) => !current);
  }

  function chooseDay(day: Date) {
    const selected = dayValue(day);
    if (!sameMonth(day, viewMonth)) setViewMonth(new Date(day.getFullYear(), day.getMonth(), 1));
    if (!selectingEnd || !value.from) {
      onChange({ from: selected, to: '' });
      setSelectingEnd(true);
      return;
    }
    onChange(selected < value.from
      ? { from: selected, to: value.from }
      : { from: value.from, to: selected });
    setSelectingEnd(false);
    setOpen(false);
  }

  const rangeLabel = value.from
    ? `${displayDate(value.from)} – ${value.to ? displayDate(value.to) : 'Chọn ngày kết thúc'}`
    : 'Chọn khoảng ngày';

  return (
    <div ref={root} className={`admin-audit-range-picker${open ? ' is-open' : ''}`}>
      <button
        ref={trigger}
        type="button"
        className={`admin-audit-range${disabled ? ' is-disabled' : ''}`}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? calendarId : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={openCalendar}
      >
        <span className="admin-audit-range__label">Từ ngày - đến ngày</span>
        <svg className="admin-audit-range__icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M8 14h3M8 17h6" />
        </svg>
        <span className="admin-audit-range__value">{rangeLabel}</span>
      </button>
      {open && (
        <div id={calendarId} className="admin-audit-calendar" role="dialog" aria-label="Chọn khoảng ngày">
          <div className="admin-audit-calendar__header">
            <button type="button" aria-label="Tháng trước" onClick={() => setViewMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
            <strong>{monthLabel}</strong>
            <button type="button" aria-label="Tháng sau" onClick={() => setViewMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
          </div>
          <p className="admin-audit-calendar__instruction" aria-live="polite">
            {selectingEnd ? 'Chọn ngày kết thúc' : 'Chọn ngày bắt đầu'}
          </p>
          <div className="admin-audit-calendar__grid">
            {weekdays.map((weekday) => <span className="admin-audit-calendar__weekday" key={weekday}>{weekday}</span>)}
            {days.map((day) => {
              const key = dayValue(day);
              const isStart = key === value.from;
              const isEnd = Boolean(value.to) && key === value.to;
              const isBetween = Boolean(value.from && value.to && key > value.from && key < value.to);
              const className = [
                'admin-audit-calendar__day',
                !sameMonth(day, viewMonth) && 'is-outside',
                isBetween && 'is-between',
                isStart && 'is-start',
                isEnd && 'is-end',
              ].filter(Boolean).join(' ');
              return <button
                type="button"
                className={className}
                key={key}
                aria-label={new Intl.DateTimeFormat('vi-VN', { dateStyle: 'long' }).format(day)}
                aria-pressed={isStart || isEnd}
                onClick={() => chooseDay(day)}
              >{day.getDate()}</button>;
            })}
          </div>
        </div>
      )}
    </div>
  );
}
