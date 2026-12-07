import { Children, Fragment, cloneElement, createContext, isValidElement, useContext, useId, useState, useSyncExternalStore } from 'react';
import type { ComponentPropsWithoutRef, ReactElement, ReactNode } from 'react';
import './ResponsiveTable.css';

type Cell = ReactElement<ComponentPropsWithoutRef<'td'>>;
type Row = ReactElement<ComponentPropsWithoutRef<'tr'>>;
type TableLayout = { columns: Set<number>; headers: Cell[] };
const layoutContext = createContext<TableLayout | null>(null);
const compactQuery = '(max-width: 640px)';

function subscribeToCompactLayout(update: () => void) {
  const media = window.matchMedia(compactQuery);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

function cellsIn(children: ReactNode): Cell[] {
  const cells: Cell[] = [];
  Children.forEach(children, child => {
    if (!isValidElement<Cell['props']>(child)) return;
    if (child.type === Fragment) cells.push(...cellsIn(child.props.children));
    if (child.type === 'th' || child.type === 'td') cells.push(child);
  });
  return cells;
}

/** Keep the selected column indexes on narrow screens. Negative indexes count back from the last column. */
export function ResponsiveTable({ compact, children, className, ...props }: ComponentPropsWithoutRef<'table'> & { compact: readonly number[] }) {
  const isCompact = useSyncExternalStore(subscribeToCompactLayout, () => window.matchMedia(compactQuery).matches, () => false);
  if (!isCompact) return <table className={className} {...props}>{children}</table>;

  const sections = Children.toArray(children);
  const head = sections.find(section => isValidElement<Row['props']>(section) && section.type === 'thead');
  const heading = isValidElement<Row['props']>(head) ? Children.toArray(head.props.children)[0] : null;
  const headers = isValidElement<Row['props']>(heading) ? cellsIn(heading.props.children) : [];
  const columns = new Set(compact.map(column => column < 0 ? headers.length + column : column)
    .filter(column => column >= 0 && column < headers.length));

  function renderRows(nodes: ReactNode): ReactNode {
    return Children.map(nodes, node => {
      if (!isValidElement<Row['props']>(node)) return node;
      if (node.type === Fragment) return cloneElement(node, {}, renderRows(node.props.children));
      if (node.type === 'tr') return <CompactRow row={node} />;
      return node;
    });
  }

  return <layoutContext.Provider value={{ columns, headers }}>
    <table className={`${className ?? ''} responsive-table`} {...props}>
      {Children.map(children, section => {
        if (!isValidElement<Row['props']>(section)) return section;
        if (section.type === 'thead' && isValidElement<Row['props']>(heading)) {
          return cloneElement(section, {}, cloneElement(heading, {}, headers.flatMap((header, index) =>
            columns.has(index) ? [cloneElement(header, { key: index })] : [])));
        }
        if (section.type === 'tbody') return cloneElement(section, {}, renderRows(section.props.children));
        return section;
      })}
    </table>
  </layoutContext.Provider>;
}

/** Use for rows rendered by a component inside a ResponsiveTable. */
export function ResponsiveTableRow(props: ComponentPropsWithoutRef<'tr'>) {
  const layout = useContext(layoutContext);
  const row = <tr {...props} />;
  return layout ? <CompactRow row={row} /> : row;
}

function CompactRow({ row }: { row: Row }) {
  const layout = useContext(layoutContext);
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const cells = cellsIn(row.props.children);
  if (!layout || !cells.length) return row;
  const { columns, headers } = layout;
  if (cells.length === 1 && cells[0]?.props.colSpan) {
    return cloneElement(row, {}, cloneElement(cells[0], { colSpan: columns.size }));
  }
  const secondary = cells.flatMap((cell, index) => columns.has(index) ? [] : [{ cell, index }]);
  const primary = cells.flatMap((cell, index) => columns.has(index) ? [{ cell, index }] : []);
  const disclosureCell = primary.find(({ cell }) => cell.props.scope === 'row')?.index ?? primary[0]?.index;
  return <>
    {cloneElement(row, {}, primary.map(({ cell, index }) => cloneElement(cell, { key: index }, <>
      {cell.props.children}
      {index === disclosureCell && secondary.length > 0 && <button type="button" className="responsive-table__toggle"
        aria-expanded={expanded} aria-controls={expanded ? detailsId : undefined}
        onClick={event => { event.stopPropagation(); setExpanded(value => !value); }}>
        {expanded ? 'Thu gọn' : 'Xem thêm'}
      </button>}
    </>)))}
    {expanded && secondary.length > 0 && <tr id={detailsId} className="responsive-table__details">
      <td colSpan={columns.size}>
        <dl>{secondary.map(({ cell, index }) => <div key={index}>
          <dt>{headers[index]?.props['aria-label'] ?? headers[index]?.props.children}</dt>
          <dd>{cell.props.children}</dd>
        </div>)}</dl>
      </td>
    </tr>}
  </>;
}
