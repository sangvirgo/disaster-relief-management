type Table = {
  title: string;
  note?: string;
  headers: string[];
  numericColumns?: number[];
  /** Index of the centred unit column. Older reports derive it from the table shape. */
  unitColumn?: number;
  grouped?: boolean;
  rows: (string | number)[][];
};
/** A detail table: its own sheet in Excel, a further table in PDF and print. */
export type ReportSection = Table;
export type Report = Table & {
  subtitle?: string;
  issued?: string;
  sections?: ReportSection[];
};

export const emptySection = 'Không có dữ liệu.';

export function quantityCell(value: unknown) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n : '—';
}

type Page<T> = { items: T[]; next_cursor?: string | null; cursor?: string | null; more?: boolean };

// Restart from the first page, regardless of the current table position.
export async function reportRows<T>(load: (cursor?: string) => Promise<Page<T>>) {
  const rows: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await load(cursor);
    rows.push(...page.items);
    cursor = page.next_cursor || (page.more && page.cursor) || undefined;
    if (page.more && !cursor) throw new Error('Thiếu trang dữ liệu.');
    if (cursor && seen.has(cursor)) throw new Error('Trang dữ liệu bị lặp.');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return rows;
}

// A4 with binding space on the left. PDF uses points and Excel uses inches.
export const marginsMm = [25, 20, 20, 20] as const;

export function reportLayout({ headers, rows, grouped, unitColumn, numericColumns = [] }: Table) {
  const wide = headers.length > 4;
  const labels = grouped ? ['Chỉ tiêu', ...headers.slice(2)] : headers;
  const columns = labels.map((name, index) => {
    const numeric = numericColumns.includes(grouped ? index + 1 : index);
    const longest = rows.reduce(
      (n, row) => Math.max(n, String(row[grouped ? index + 1 : index]).length),
      name.length
    );
    const width = numeric
      ? Math.max(14, Math.min(19, name.length + 3), longest + 4)
      : grouped && index === 0
        ? 44
        : labels.length === 2
          ? 55
          : Math.min(32, Math.max(index === 0 ? 24 : 12, longest + 4));
    return { name, numeric, width };
  });
  columns.unshift({ name: 'STT', numeric: false, width: 8 });
  let group = 0;
  let detail = 0;
  const lines = rows.map((row, index) => {
    const total = !!grouped && (index === 0 || row[0] !== rows[index - 1][0]);
    if (total) {
      group++;
      detail = 0;
    }
    const values = grouped
      ? [total ? String(group) : group + '.' + ++detail, row[total ? 0 : 1], ...row.slice(2)]
      : [index + 1, ...row];
    return { total, values };
  });
  const units = unitColumn !== undefined ? unitColumn + 1 : grouped && labels.length === 3 ? 2 : wide ? 2 : -1;
  return { columns, lines, wide, units };
}

// The writer's sheet options omit custom page margins and scaling.
export function printSheet(xml: string, wide: boolean) {
  const [left, top, right, bottom] = marginsMm.map((mm) => (mm / 25.4).toFixed(5));
  const settings =
    '<printOptions horizontalCentered="1"/>' +
    `<pageMargins left="${left}" right="${right}" top="${top}" bottom="${bottom}" header="0.39" footer="0.39"/>` +
    `<pageSetup paperSize="9" orientation="${wide ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    '<headerFooter><oddFooter>&amp;CTrang &amp;P / &amp;N</oddFooter></headerFooter>';
  return xml
    .replace(/<worksheet\b[^>]*>/, '$&<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
    .replace('</worksheet>', settings + '</worksheet>');
}

/** Excel limits sheet names to 31 characters and rejects some punctuation. */
function sheetName(title: string) {
  return title.replace(/[\\/?*[\]:']/g, ' ').slice(0, 31).trim();
}

function sheetFor(report: Report, sheet: string) {
  const { columns, lines, wide, units } = reportLayout(report);
  const bold = 'bold' as const;
  const center = 'center' as const;
  const heading = { columnSpan: columns.length, align: center, alignVertical: center, wrap: true };
  const cell = {
    alignVertical: center,
    borderStyle: 'thin' as const,
    borderColor: '#909090',
    wrap: true,
  };
  const banner = { height: 25, alignVertical: center, bottomBorderStyle: 'medium' as const };
  const identitySpan = columns.length - 2;
  return {
    data: [
      [
        { ...banner, value: 'RELIVA', fontWeight: bold, fontSize: 11, columnSpan: identitySpan },
        ...Array(identitySpan - 1).fill(null),
        {
          ...banner,
          value: report.issued || '',
          align: 'right' as const,
          fontSize: 10,
          columnSpan: 2,
        },
      ],
      [
        {
          ...heading,
          value: report.title.toLocaleUpperCase('vi-VN'),
          fontWeight: bold,
          fontSize: 16,
          height: 40,
        },
      ],
      [
        {
          ...heading,
          value: report.subtitle || '',
          fontStyle: 'italic' as const,
          fontSize: 11,
          height: 29,
        },
      ],
      columns.map(({ name }) => ({
        ...cell,
        value: name,
        backgroundColor: '#E2E2E2',
        bottomBorderColor: '#202020',
        fontWeight: bold,
        align: center,
        height: 36,
      })),
      ...lines.map(({ total, values }) => {
        const height = Math.max(
          25,
          ...values.map((v, i) => 18 * Math.ceil(String(v).length / (columns[i].width - 4)) + 7)
        );
        return values.map((value, i) => {
          const style = {
            ...cell,
            height,
            align:
              i === 0 || i === units
                ? center
                : columns[i].numeric
                  ? ('right' as const)
                  : ('left' as const),
            indent: i === 0 || i === units ? undefined : 1,
            backgroundColor: total ? '#F2F2F2' : undefined,
            fontWeight: total ? bold : undefined,
          };
          return typeof value === 'number'
            ? {
                ...style,
                value,
                format: Number.isInteger(value) ? '#,##0' : '#,##0.' + '#'.repeat(12),
              }
            : { ...style, value };
        });
      }),
      ...(lines.length
        ? []
        : [[{ ...cell, value: emptySection, align: center, columnSpan: columns.length, height: 25 }]]),
      ...(report.note
        ? [
            [
              {
                ...heading,
                value: report.note,
                align: 'left' as const,
                fontStyle: 'italic' as const,
                fontSize: 10,
                height: 30,
              },
            ],
          ]
        : []),
    ],
    sheet,
    showGridLines: false,
    stickyRowsCount: 4,
    columns: columns.map(({ width }) => ({ width })),
    wide,
  };
}

export async function workbook(report: Report) {
  const { default: write } = await import('write-excel-file/universal-single-thread');
  const { sections = [], subtitle, issued } = report;
  const sheets = [
    sheetFor(report, sections.length ? 'Tổng hợp' : 'Báo cáo'),
    ...sections.map((section) => sheetFor({ ...section, subtitle, issued }, sheetName(section.title))),
  ];
  return write(
    sheets.map(({ wide: _wide, ...sheet }) => sheet),
    {
      fontFamily: 'Times New Roman',
      fontSize: 12,
      features: [
        {
          files: {
            transform: {
              'xl/worksheets/sheet{id}.xml': {
                transform: (xml, _options, { sheetIndex }) => printSheet(xml, sheets[sheetIndex].wide),
              },
              'xl/workbook.xml': {
                transform: (xml) =>
                  xml.replace(
                    '<definedNames/>',
                    '<definedNames>' +
                      sheets
                        .map(({ sheet }, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${sheet}'!$4:$4</definedName>`)
                        .join('') +
                      '</definedNames>'
                  ),
              },
            },
          },
        },
      ],
    }
  ).toBlob();
}
