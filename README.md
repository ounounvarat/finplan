# FinPlan: management performance & planning (v0.1)

Browser app for finance teams: Actual vs Plan vs Estimate vs Last Year by product, with P&L,
variance bridge, plan/estimate input and CSV import. No server, no install, no internet.
Data stays in the browser.

## Run it
- Development: open `index.html` (double-click), or serve the folder: `python3 -m http.server 8000`.
- Single file to send or demo: `python3 tools/bundle.py` then open `dist/finplan.html`.

## Docs
- [Portfolio overview (PDF)](docs/FinPlan-overview.pdf)
- [User guide (PDF)](docs/FinPlan-user-guide.pdf)

## Terms
| Term | Meaning |
|---|---|
| CM / YTD / FY | Current month / year to date / full year (the period switch on every screen) |
| ACT | Actual, exists up to the **last closed period** (Settings) |
| PLAN | Budget, all 12 periods |
| EST | Estimate = Actual for closed periods + Plan for open periods, scaled by each product's recent volume, price and unit-cost attainment |
| LY | Last year actuals |

## Demo years
Two demo years, switched with the **Year** selector in the filter bar:
- **2026**: actuals to October, Plan, Estimate, compared with 2025.
- **2025**: a fully closed year. Its Actual is exactly the Last Year that the 2026 report shows, its Plan and its Last Year (2024) are derived from that. Products launched in 2026 do not exist in 2025.
Plan edits are stored per year, so editing one year never changes the other.

**Imported data is per year too.** Choose the fiscal year on the Data screen before importing. Importing a year's Actual also makes it the next year's Last Year (unless you import an explicit Last Year), and sets the last closed period to the last month in the file. The Year selector lists the demo years plus every year you have imported.

## Screens
Summary · Products (with drill-down drawer) · Profit & Loss · Variance Bridge (volume / mix / price / cost) ·
Plan & Estimate (editable grid and quick adjust) · Data (CSV import, export, template) · Settings.

## Code layout
```
index.html          loads the scripts below in order
css/style.css       the "paper" design: cream canvas, hairline cards, black pills, orange mono labels
landing.html        marketing page (uses css/landing.css and the same calc code for its numbers)
js/config.js        scenarios, opex lines, settings + localStorage
js/util.js          DOM helper (never parses data as HTML), number formats, CSV
js/mock.js          demo company (24 retail products), seeded and repeatable; years 2025 and 2026
js/data.js          builds the dataset: demo/imported -> Estimate -> planning edits -> opex
js/calc.js          pure maths: aggregation, variances, price/volume/mix bridge
js/charts.js        SVG line, waterfall and sparkline (no libraries)
js/xlsx.js          .xlsx reader and writer (zip + XML, no libraries; works offline)
js/ui.js            shared state and components (tables, drawer, toasts)
js/views/*.js       one file per screen
tools/bundle.py     inlines everything into dist/finplan.html
```
To connect a real backend later, replace `FP.buildData()` in `js/data.js`. Everything else reads
`FP.data.rowsBy` and does not care where the rows came from.

## Import format (Excel .xlsx or CSV)
`month, product_code, product_name, category, channel, region, units, revenue, cogs`.
Month may be 1-12, a month name, or a date. Column names are matched by synonym and can be re-mapped on screen.
Excel: the header row is found automatically (title rows above it are skipped), the sheet that looks most like data opens first, and hidden sheets are ignored. Old `.xls` files are not supported; save as `.xlsx`.
Rows from another year are skipped and reported.

## Export
Every report table has **Export Excel** (numbers stay numbers; percentages are formatted as percentages). The Data screen exports all data and an import template as `.xlsx` or CSV; the Excel template includes a Read me sheet. Download the template from the Data screen.

## Known limits of v0.1
- No login or multi-user: it is a single-user, privacy-first tool. A hosted version needs a backend.
- Browser storage holds imports and edits (about 5 MB); very large files only live for the session.
- Opex lines are demo values; opex import is not built yet.
- Excel import reads values only (formulas show their last saved result); `.xls` and password-protected files are not supported.
- English only; amounts in THB; light theme only.

## License

Copyright 2026 Varatchaya S. All rights reserved. Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use, resale and redistribution as a product are not permitted without written permission.
