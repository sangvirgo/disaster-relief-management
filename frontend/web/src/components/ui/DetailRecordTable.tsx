import { useEffect, type ReactNode } from 'react';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Pager } from './Pager';
import { ResponsiveTable } from './ResponsiveTable';

/** Paginate an already bounded detail response without changing its server contract. */
export function DetailRecordTable({ recordKey, columns, compact, rows, noun = 'mục', empty }: {
  recordKey: string;
  columns: string[];
  compact: readonly number[];
  rows: { id: string; cells: ReactNode[] }[];
  noun?: string;
  empty: string;
}) {
  const [cursor, setCursor, prev, page] = useCursorNav<string>('');
  useEffect(() => setCursor(''), [recordKey, setCursor]);
  const offset = Number(cursor || 0);
  useEffect(() => { if (offset >= rows.length && offset > 0) setCursor(''); }, [offset, rows.length, setCursor]);
  const shown = rows.slice(offset, offset + LIST_PAGE_SIZE);
  if (!rows.length) return <p className="muted">{empty}</p>;
  return <>
    <div className="workspace-table-scroll"><ResponsiveTable compact={compact} className="workspace-table detail-record-table">
      <thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{shown.map(row => <tr key={row.id}>{row.cells.map((cell, index) => index === 0
        ? <th scope="row" key={index}>{cell}</th> : <td key={index}>{cell}</td>)}</tr>)}</tbody>
    </ResponsiveTable></div>
    <Pager page={page} count={shown.length} noun={noun} hasNext={offset + LIST_PAGE_SIZE < rows.length} onPrev={prev} onNext={() => setCursor(String(offset + LIST_PAGE_SIZE))} />
  </>;
}
