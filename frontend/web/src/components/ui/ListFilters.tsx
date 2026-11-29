import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Dropdown } from './Dropdown';

export type StatusOption = readonly [value: string, label: string];

/** Searches wait this long after the last keystroke before reloading the list. */
const SEARCH_DEBOUNCE_MS = 400;

/**
 * Shared filter bar for record tables: a keyword search box and a status select, both applied by the server
 * so pagination stays correct. Callers reset their cursor in `onSearch`/`onStatus`.
 */
export function ListFilters({
  search, onSearch, searchLabel, searchPlaceholder, maxLength = 100,
  status, onStatus, statuses, statusLabel = 'Trạng thái', allLabel = 'Tất cả trạng thái',
  summary, loading, children, onClear, extraActive = false,
}: {
  search?: string;
  onSearch?: (value: string) => void;
  searchLabel?: string;
  searchPlaceholder?: string;
  maxLength?: number;
  status?: string;
  onStatus?: (value: string) => void;
  statuses?: readonly StatusOption[];
  statusLabel?: string;
  allLabel?: string;
  summary?: ReactNode;
  loading?: boolean;
  /** Extra controls (chips, selects) rendered between the status select and the summary. */
  children?: ReactNode;
  /** Resets filters owned by the caller in addition to search and status. */
  onClear?: () => void;
  /** True when a caller-owned filter (passed as children) is narrowing the list. */
  extraActive?: boolean;
}) {
  const [draft, setDraft] = useState(search ?? '');
  const applied = useRef(search ?? '');
  useEffect(() => { applied.current = search ?? ''; setDraft(search ?? ''); }, [search]);
  // Callers usually pass a fresh closure each render; keep the latest one without restarting the debounce timer.
  const searchHandler = useRef(onSearch);
  searchHandler.current = onSearch;
  useEffect(() => {
    const term = draft.trim();
    if (!searchHandler.current || term === applied.current.trim()) return;
    const timer = window.setTimeout(() => { applied.current = term; searchHandler.current?.(term); }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const term = draft.trim();
    if (!onSearch || term === applied.current.trim()) return;
    applied.current = term;
    onSearch(term);
  }
  const active = Boolean((search ?? '').trim() || status || extraActive);
  return <form className="filter-bar list-filters" role="search" aria-label={searchLabel || 'Tìm và lọc danh sách'} onSubmit={submit}>
    {onSearch && <span className="filter-search">
      <span className="filter-search__icon" aria-hidden="true">⌕</span>
      <input type="search" value={draft} maxLength={maxLength} autoComplete="off" aria-label={searchLabel || 'Tìm kiếm'}
        placeholder={searchPlaceholder || 'Nhập từ khóa'} onChange={(event) => setDraft(event.target.value)} />
      <button type="submit" disabled={loading}>Tìm</button>
    </span>}
    {onStatus && statuses && <span className="filter-bar__select" data-static-label>
      <Dropdown value={status ?? ''} aria-label={statusLabel} onChange={(event) => onStatus(event.target.value)}>
        <option value="">{allLabel}</option>
        {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Dropdown>
    </span>}
    {children}
    {active && <button type="button" className="filter-bar__clear" disabled={loading} onClick={() => {
      setDraft(''); applied.current = '';
      if ((search ?? '').trim()) onSearch?.('');
      if (status) onStatus?.('');
      onClear?.();
    }}>Xóa bộ lọc</button>}
    {summary !== undefined && <span className="filter-bar__summary" role="status">{summary}</span>}
  </form>;
}
