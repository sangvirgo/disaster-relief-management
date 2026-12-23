import { useRef, useState } from 'react';
import type { Content } from 'pdfmake/interfaces';
import { emptySection, marginsMm, reportLayout, workbook, type Report, type ReportSection } from './report';
import { printReport } from './printReport';
import './reports.css';

async function documentFor(report: Report) {
  const [{ default: pdf }, { default: fonts }] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ]);
  pdf.addVirtualFileSystem(fonts);
  const { title, subtitle, issued, sections = [] } = report;
  // One orientation for the whole file: landscape as soon as any table needs the width.
  const wide = [report, ...sections].some((section) => reportLayout(section).wide);
  const [left, top, right, bottom] = marginsMm.map((mm) => (mm * 72) / 25.4);
  const numbers = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 12 });
  const rule = 0.45;
  const contentWidth = (wide ? 841.89 : 595.28) - left - right;
  function tableFor(section: ReportSection): Content[] {
    const { columns, lines, units } = reportLayout(section);
    const { grouped, note } = section;
    const dense = columns.length > 8;
    const pad = dense ? 3 : wide ? 5 : 8;
    const available = contentWidth - 2 * pad * columns.length - rule * (columns.length + 1);
    const weights = columns.map(({ width }, i) => (wide && !dense && i === 1 ? Math.max(width, 35) : width));
    const totalWidth = weights.reduce((sum, n) => sum + n, 0);
    return [
      {
        fontSize: dense ? 8 : wide ? 10 : 11,
        layout: {
          hLineWidth: (i, node) =>
            i === 0 || i === 1 || i === node.table.body.length ? 0.9 : rule,
          hLineColor: (i) => (i <= 1 ? '#202020' : '#919191'),
          vLineColor: () => '#919191',
          vLineWidth: () => rule,
          paddingLeft: () => pad,
          paddingRight: () => pad,
          paddingTop: (i) => (i === 0 ? 8 : 5),
          paddingBottom: (i) => (i === 0 ? 8 : 5),
        },
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: weights.map((w) => (available * w) / totalWidth),
          body: [
            columns.map(({ name }) => ({
              text: name,
              bold: true,
              fillColor: '#E2E2E2',
              alignment: 'center' as const,
            })),
            ...lines.map(({ total, values }) =>
              values.map((value, i) => ({
                text: typeof value === 'number' ? numbers.format(value) : value,
                alignment:
                  i === 0 || i === units
                    ? ('center' as const)
                    : columns[i].numeric
                      ? ('right' as const)
                      : ('left' as const),
                bold: total,
                fillColor: total ? '#F2F2F2' : undefined,
                marginLeft: grouped && !total && i === 1 ? 10 : 0,
              }))
            ),
          ],
        },
      },
      ...(lines.length ? [] : [{ text: emptySection, italics: true, fontSize: 10, marginTop: 6 }]),
      ...(note ? [{ text: note, italics: true, fontSize: 9, marginTop: 10 }] : []),
    ];
  }
  return pdf.createPdf({
    info: { title, author: 'Reliva' },
    pageSize: 'A4',
    pageOrientation: wide ? 'landscape' : 'portrait',
    pageMargins: [left, top, right, bottom],
    defaultStyle: { fontSize: wide ? 10 : 11, lineHeight: 1.12, color: '#202020' },
    footer: (page, total) => ({
      columns: [
        { text: 'Reliva   /   ' + title },
        { text: 'Trang ' + page + ' / ' + total, alignment: 'right', width: 'auto' },
      ],
      color: '#505050',
      fontSize: 9,
      margin: [left, 18, right, 0],
    }),
    content: [
      {
        columns: [
          { text: 'RELIVA', bold: true, fontSize: 12, width: 'auto' },
          { text: issued || '', alignment: 'right', fontSize: 9, marginTop: 2 },
        ],
      },
      {
        canvas: [
          {
            type: 'line',
            x1: 0,
            x2: contentWidth,
            y1: 0,
            y2: 0,
            lineWidth: 1,
          },
        ],
        margin: [0, 5, 0, 16],
      },
      { text: title.toLocaleUpperCase('vi-VN'), alignment: 'center', bold: true, fontSize: 17 },
      {
        text: subtitle || '',
        alignment: 'center',
        italics: true,
        fontSize: 10,
        margin: [0, 6, 0, 18],
      },
      ...tableFor(report),
      ...sections.flatMap((section) => [
        { text: section.title, bold: true, fontSize: 13, pageBreak: 'before' as const, marginBottom: 8 },
        ...tableFor(section),
      ]),
    ],
  });
}

const actions = { xlsx: 'Xuất Excel', pdf: 'Xuất PDF', print: 'In' };

function ActionIcon({ action }: { action: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {action === 'print' ? (
        <path d="M6 9V3h12v6M6 17H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M6 14h12v7H6zM18 11.5h.5" />
      ) : (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6" />
          {action === 'xlsx' ? <path d="m9 11 6 7m0-7-6 7" /> : <path d="M12 10v8m-3-3 3 3 3-3" />}
        </>
      )}
    </svg>
  );
}
export function ReportActions({
  build,
  disabled,
}: {
  build: () => Report | Promise<Report>;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const group = useRef<HTMLDivElement>(null);
  async function run(action: string) {
    setBusy(action);
    setError('');
    const preview = action === 'print' ? window.open('', '_blank') : null;
    let opened = false;
    try {
      if (action === 'print' && !preview) throw new Error();
      if (preview) preview.document.body.textContent = 'Đang chuẩn bị bản in…';
      const report = await build();
      if (!report.rows.length) {
        setError('Chưa có số liệu để xuất hoặc in.');
        return;
      }
      const stamp = new Date();
      const name =
        report.title
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replaceAll('đ', 'd')
          .replace(/[^a-z0-9]+/g, '-') +
        '-' +
        stamp.toISOString().slice(0, 10);
      const output = {
        ...report,
        issued:
          'Lập lúc ' +
          stamp.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) +
          ' ngày ' +
          stamp.toLocaleDateString('vi-VN'),
      };
      if (preview) {
        if (!group.current || preview.closed) return;
        printReport(preview, output);
        opened = true;
      } else if (action === 'xlsx') {
        const blob = await workbook(output);
        if (!group.current) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = name + '.xlsx';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      } else {
        const pdf = await documentFor(output);
        if (!group.current) return;
        await pdf.download(name + '.pdf');
      }
    } catch {
      setError(
        action === 'print'
          ? 'Không thể mở bản in. Hãy thử tải PDF để in.'
          : 'Không thể xuất báo cáo. Vui lòng thử lại.'
      );
    } finally {
      if (!opened) preview?.close();
      setBusy('');
    }
  }
  return (
    <div ref={group} className="report-actions" role="group" aria-label="Xuất và in báo cáo">
      {Object.entries(actions).map(([key, name]) => (
        <button
          type="button"
          className={`report-action report-action--${key}`}
          key={key}
          disabled={disabled || !!busy}
          onClick={() => void run(key)}
        >
          <ActionIcon action={key} />
          {busy === key ? 'Đang tạo…' : name}
        </button>
      ))}
      {error && (
        <small role="alert" className="field-error">
          {error}
        </small>
      )}
    </div>
  );
}
