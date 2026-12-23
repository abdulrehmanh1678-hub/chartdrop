# ChartDrop

[![CI](https://github.com/abdulrehmanh1678-hub/chartdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/abdulrehmanh1678-hub/chartdrop/actions/workflows/ci.yml)

**Drop in a messy CSV. Get clean data, a profile of every column and charts you can hand to a client.**

ChartDrop runs entirely in the browser. There is no server, no account and no upload, and the page's security policy blocks every network connection, so the file cannot leave the tab.

**[Open the live app](https://abdulrehmanh1678-hub.github.io/chartdrop/)** and press "Try the sample".

![A board of charts made from the sample file](docs/charts.png)

## What it does

**Cleans, and shows its work.** It finds extra spaces, empty rows and columns, duplicate rows and different spellings of one value ("harbour", "HARBOUR " and "Harbour"). Each fix says how many cells it touches, gives examples and can be switched off.

**Works out what each column is.** Numbers can carry currency signs, brackets for negatives or a decimal comma. Dates can be written in several ways in one column. Codes such as `00742` stay text. Values that do not fit, like 31 February, are blanked and listed.

**Fills gaps your way.** For each column: leave blank, remove the row, or fill with the average, the median, the most common value, the value above or one you type.

**Suggests a first board.** Bars, lines over time, distributions, scatter plots and a correlation table, all editable. Filters apply to every chart and number on the page.

**Exports what people ask for:**

| Export | What is in it |
|---|---|
| CSV or JSON | The clean table, or only the filtered rows |
| PNG or SVG | Any chart, with its title and legend |
| HTML report | One file with what was fixed, every column and the charts |
| Cleaning recipe | Your choices as JSON, to use again on next month's file |

| Cleaning | Rows, with changed cells marked |
|---|---|
| ![The cleaning view with its switches](docs/clean.png) | ![The table of clean rows with a filter open](docs/rows.png) |

| Column profiles | Dark mode |
|---|---|
| ![A card for each column with its statistics](docs/columns.png) | ![The board of charts in dark mode](docs/charts-dark.png) |

## Run it

You need Node 22.22 or newer.

```bash
git clone https://github.com/abdulrehmanh1678-hub/chartdrop.git
cd chartdrop
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`. It uses relative paths, so it works on GitHub Pages, any static host or a sub-folder.

## How it is built

React and TypeScript, with no other runtime dependency. The CSV reader, the cleaning engine, the statistics and the charts are written for this project.

```
src/lib/     Plain functions with no DOM: the part worth testing hardest
  csv.ts       reads and writes delimited text (RFC 4180, and what real exports get wrong)
  values.ts    turns text into numbers, dates and yes/no
  infer.ts     decides what type a column is
  clean.ts     applies a recipe and reports every fix
  stats.ts     column statistics, histograms, correlation
  chart.ts     turns a chart's settings into numbers
  scene.ts     turns those numbers into shapes
src/ui/      The screens
e2e/         Browser tests that run the production build in Chrome
```

Some choices worth knowing about:

- **A recipe, not edits.** Cleaning is a pure function of the file and a small recipe. Nothing is changed in place, so any fix can be undone at any time and each row keeps its original line number.
- **Charts are data first.** `scene.ts` produces a list of shapes. The screen, the SVG export and the report all draw that same list, and tests can check it without a browser.
- **Honest charts.** A month without orders counts as zero in a total and as a gap in an average. The long tail is only gathered into "others" when the values really add up. Filters never change a series' colour.
- **Exports are safe to open.** Text that a spreadsheet would run as a formula is disarmed, and everything from the file is escaped in the SVG and HTML.
- **Accessible.** Charts can be read with the arrow keys and as tables, and the palette keeps neighbours apart for colour-blind readers.

## Tests

```bash
npm test          # unit and interface tests
npm run coverage  # the same, with a coverage report
npm run lint
npm run build && npm run e2e   # needs Chrome
```

CI runs all of it on every push. The browser tests also check that no label overlaps another, that every view fits a phone, that a saved PNG is a real picture and that the page makes no request to another site.

## Limits

- Files up to 150 MB open. Cleaning 100,000 rows takes about a second on a laptop.
- It reads CSV, TSV and other delimited text. Save Excel files as CSV first.
- When every date in a column could be day first or month first, it assumes day first and tells you. You can switch it.
- Work is not saved. Closing the tab forgets the file, and that is on purpose.

The sample file is made up. `npm run sample` writes it again.

## License

[MIT](LICENSE)
