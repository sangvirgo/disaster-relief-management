# Report exports and printing

The 2026-12-21 extension to FR-RPT-01 and FR-RPT-02 adds XLSX, PDF and print actions. The original CSV proposal and sensitive-export audit requirements remain separate. No new API, permissions or database objects are required.

- Staff Web dashboards offer exports in the Reports tab for accounts, response, the seven-day SOS summary and operations. Charts become tables of totals and categories. The seven-day summary includes the reporting window.
- Since 2026-12-23 (user request) each dashboard export also carries detail lists, read from the existing list APIs when the user exports. The dashboard pages still show counts only. Excel puts each list on its own sheet after `Tổng hợp`; PDF and print start each list on a new page.
  - Operations: warehouses (including empty ones), stock per warehouse, stock totals per item, supply gaps, goods handed to teams, transfers, stock adjustments, donation drives, donated goods and, for reviewers, disputes.
  - Coordinator: open and finished SOS, SOS supply needs, teams and campaigns. The seven-day report lists the SOS received in that window.
  - Administrator: accounts with roles, and teams. Administrators have no permission to read individual SOS.
  - Lists follow the permissions and scope of the signed-in user. A list answered with 403 is left out and named in the note; any other failure stops the export.
- Stock and reconciliation reports read all pages again from the first cursor with the selected filters. These are live reads, so concurrent changes may affect the result. An incomplete cursor chain or failed request prevents file creation.
- Fields are selected one by one (`dashboardDetails.ts`). Exports exclude raw API responses, map coordinates, phone numbers and donor names.

## Document layout

The Reliva template separates the issue date from the data timestamp, reporting period or warehouse. It uses numbered indicators, separate units and quantities, gray column headings, and bold group totals. Each chart has its own population and its total must be read independently. Stock quantities are never added across different items or units.

The design references are [disaster statistics form 01/TKTH](https://moit.gov.vn/upload/2005517/20210623/_43_2015_TTLT-BNNPTNT-BKHDT.pdf#page=10) for the indicator and unit columns and [the inventory summary example](https://apiv2.business.gov.vn/medias/CmsPost/310e73bb-2532-49e0-b005-642ce84da824.pdf#page=53) for the reporting period and material breakdown. These are layout references only. Reliva does not issue an official government form.

PDF and workbook print settings use A4, landscape for wide tables, a 25 mm left margin and 20 mm elsewhere. Excel repeats row 4 and fits the table to one page across. Narrow browser prints retain the receipt format.

## Acceptance checks

Run npm ci, npm test and npm run build in frontend/web.

1. Compare a dashboard panel against its workbook and A4 PDF. Verify Vietnamese labels and numeric cells. Preview the print action on A4 and 48 mm paper. The selected paper size controls the layout. Paper up to 130 mm wide uses labeled fields for each record.
2. Select a warehouse, navigate to a later page, and verify that exported rows cover all pages for that warehouse. Confirm that missing reconciliation values remain distinct from zero.
3. Verify that citizen pages, Mobile, routine stock lists, dashboard overviews and donation drive suggestions have no export or print actions.
4. Interrupt a later page request. Verify that the client reports an error and produces no partial file.
