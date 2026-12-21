import { reportLayout, type Report } from './report';

// Let the print driver supply the page dimensions, including receipt rolls.
const styles = `
  @page { size: auto; margin: 20mm 20mm 20mm 25mm; }
  body { margin: 0; color: black; font: 11pt/1.35 'Times New Roman', serif; overflow-wrap: anywhere; }
  header { display:flex; justify-content:space-between; gap:6pt; border-bottom:1pt solid; padding-bottom:5pt; margin-bottom:14pt; }
  header span { font-size:10pt; text-align:right; }
  h1 { margin: 0; font-size: 16pt; text-transform: uppercase; text-align: center; }
  p { margin: 6pt 0 18pt; text-align: center; font-style: italic; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { padding: 5pt; text-align: left; vertical-align: middle; border: .6pt solid black; }
  th { text-align: center; background:#e2e2e2; }
  tr.total { font-weight:bold; background:#f2f2f2; }
  td.center { text-align:center; }
  footer { font-size:10pt; margin-top:10pt; font-style:italic; }
  td.numeric { text-align: right; font-variant-numeric: tabular-nums; }
  tr { break-inside: avoid; }
  @media screen { body { max-width: 210mm; margin: 20px auto; padding: 12px; } }
  @media print and (max-width: 130mm) {
    @page { margin: 5mm; }
    body { font: 9pt/1.4 Arial, sans-serif; }
    header { display:block; text-align:center; margin-bottom:6pt; }
    header span { display:block; text-align:center; font-size:8pt; }
    footer { font-size:8pt; }
    h1 { font-size: 12pt; color: black; }
    p { font-size: 8pt; margin-bottom: 6pt; }
    thead { display: none; }
    table, tbody, tr, td { display: block; }
    tr { padding: 4pt 0; border-top: 1px dashed black; }
    colgroup { display:none; }
    td, td.numeric, td.center { text-align: left; padding: 0; border: 0; }
    td::before { content: attr(data-label) ': '; font-weight: bold; }
  }
`;

export function printReport(preview: Window, report: Report) {
  const { title, subtitle, issued, note } = report;
  const { columns, lines, units } = reportLayout(report);
  const doc = preview.document;
  doc.documentElement.lang = 'vi';
  doc.title = title;
  const style = doc.createElement('style');
  style.textContent = styles;
  doc.head.append(style);
  const banner = doc.createElement('header');
  const brand = doc.createElement('strong');
  brand.textContent = 'RELIVA';
  const date = doc.createElement('span');
  date.textContent = issued || '';
  banner.append(brand, date);
  const heading = doc.createElement('h1');
  heading.textContent = title;
  const details = doc.createElement('p');
  details.textContent = subtitle || '';
  const table = doc.createElement('table');
  const widths = doc.createElement('colgroup');
  const sum = columns.reduce((n, col) => n + col.width, 0);
  for (const { width } of columns) {
    const col = doc.createElement('col');
    col.style.width = (100 * width) / sum + '%';
    widths.append(col);
  }
  table.append(widths);
  const header = table.createTHead().insertRow();
  for (const { name: label } of columns) {
    const cell = doc.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    header.append(cell);
  }
  const body = table.createTBody();
  const numbers = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 12 });
  for (const { total, values: row } of lines) {
    const line = body.insertRow();
    if (total) line.className = 'total';
    row.forEach((value, index) => {
      const cell = line.insertCell();
      cell.dataset.label = columns[index].name;
      if (index === 0 || index === units) cell.className = 'center';
      else if (columns[index].numeric) cell.className = 'numeric';
      cell.textContent = typeof value === 'number' ? numbers.format(value) : value;
    });
  }
  doc.body.replaceChildren(banner, heading, details, table);
  if (note) {
    const footer = doc.createElement('footer');
    footer.textContent = note;
    doc.body.append(footer);
  }
  preview.focus();
  preview.print();
}
