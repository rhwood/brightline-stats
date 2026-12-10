# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A static site that charts Brightline ridership, fares, and revenue from Brightline monthly reports. The
data lives in three hand-maintained CSVs (`src/monthly-ridership.csv`, `src/monthly-revenue.csv`, `src/monthly-fare.csv`). Deployed to GitHub Pages
under `/brightline-stats/` on every push to `main`.

## Commands

Node ≥ 22.18 runs the TypeScript sources directly (type stripping); `tsc` is only used for type-checking.

```sh
npm run start:dev    # build + serve at http://localhost:8080/, restarts on changes in src/
npm run build        # type-check, then write dist/ (build:gh uses BASE_PATH=/brightline-stats/)
npm test             # node:test with coverage (writes coverage/lcov.info)
npm run lint         # eslint src test
npm run format       # prettier (single quotes, 120 cols)
npm run ci-checks    # type-check + lint + test
```

Single test file / single test:

```sh
node --test test/chart.test.ts
node --test --test-name-pattern="normalizes the base path" test/build.test.ts
```

`BASE_PATH` and `PORT` env vars control the base path and preview port.

## Architecture

Everything is rendered at build time in Node; the browser gets plain HTML with inline SVG charts, one CSS file, and a
tiny ES module. There are no runtime dependencies. Build dependencies are esbuild (bundles/minifies `src/client/`) and
`lucide-static`, whose SVGs `layout.ts#lucideIcon` inlines into the HTML at build time.

Build flow (`src/build/build.ts`): `loadData()` parses all three CSVs via `csv.ts` → bundles `src/client/main.ts` and
minifies `styles.css` with esbuild → for each `Page` in `pages.ts` (plus `notFound`), `layout.ts#renderPage` wraps
`page.body(data, base)` in the page shell → writes `<path>.html` into `dist/` (replaced wholesale each build). Asset
URLs get a content hash query string for cache busting. `serve.ts` mimics GitHub Pages (extensionless URLs →
`.html`, 404 fallback).

- **`pages.ts`** is where content lives: the `nav` tree (pages and groups) drives both routes and the sidebar, and
  `pages` is derived from it. Brightline has one route, so pages are split by trip length and by measure, not by
  corridor:
  - Overall (`/`), `trip/short` and `trip/long` (nav group "Trip Length") each compose `ridership()`, `fare()` and
    `revenue()` sections; the trip pages add `notes()`.
  - `ridership`, `fares` and `revenues` each show one measure overall, then a last-12-months chart comparing short,
    long and (revenue only) ancillary, then `notes()`.
  - `sources` and `support` are text only.

  Adding a page = define a `Page` and add it to `nav`; `test/build.test.ts` has a `titles` map of expected output
  files.
- **Columns mean different things in each CSV**, despite sharing the names `short`, `long` and `ancillary`:

  | CSV       | `short`, `long`           | `ancillary`                            | Overall value                |
  | --------- | ------------------------- | -------------------------------------- | ---------------------------- |
  | ridership | riders                    | always blank                           | `short + long`               |
  | revenue   | millions of dollars       | ancillary revenue, millions of dollars | `short + long + ancillary`   |
  | fare      | average dollars per rider | **overall average fare**, as reported  | `ancillary`; never add fares |

  Never label the fare CSV's `ancillary` column as ancillary revenue. `note-*` columns only document the header.
- **Series functions** (`SeriesFn: Row → number | undefined`) decide what is plotted; `undefined` means "no data
  this month". Data starts in April 2023 and long distance service in September 2023; `long` is blank before then
  and parses as 0. Drop a column's months before its first nonzero month, so long distance is not plotted as 0
  riders or a $0 fare; overall values use whichever columns have started.
- **`chart.ts`** renders SVG, legend and an accessible data table.
  - `renderChart` is the monthly multi-year line chart (latest `MONTHLY_YEARS` = 7 years).
  - `renderRollingChart` is the last-12-months line chart, one line per trip length or revenue source.
  - `renderAnnualChart` is a line chart of every year with year-over-year change. Ridership and revenue are totals;
    fares are averages weighted by each month's riders. All changes are percentages.
  - Compare years only over months that both have. This covers the year in progress and also 2024, because 2023
    starts in April (September for long distance).
  - Formats: ridership `267,765`, fares `$53.90`, revenue `$18.2 million`.
- **Year colours are global**: `colorSlot(year)` counts from `FIRST_COLOR_YEAR` (2023) modulo `COLOR_SLOTS` (8), so
  a year has the same colour on every page. `MONTHLY_YEARS` must stay below `COLOR_SLOTS`. Rolling charts colour by
  trip length or revenue source instead, also consistently across pages. Colours are CSS vars
  `--series-1..8` in `styles.css`; `test/styles.test.ts` enforces ≥ 3:1 contrast against `--surface` in both modes.
- **Theme**: every themed colour var in `:root` is a `light-dark(light, dark)` pair (no `prefers-color-scheme`
  blocks). `color-scheme` picks the side: `light dark` (system) by default, forced by `data-theme="light|dark"` on
  `<html>`. The masthead switcher (System/Light/Dark) saves the choice in `localStorage` key `theme` (absent =
  system); the `layout.ts` head script applies it before paint.
- **Client (`src/client/main.ts`)**: sidebar toggle, theme switcher and chart tooltips. Tooltips read
  `data-l`/`data-v`/`data-d` attributes emitted by `chart.ts` (`data-d` is newline-joined change lines) and pick the
  nearest point via `nearest.ts` (`data-nearest="x"` for annual charts).
- The narrow-screen breakpoint `(max-width: 767px)` is duplicated in `layout.ts` (`NARROW_QUERY`, also used by the
  pre-paint head script), `main.ts`, and `styles.css` — keep all three in sync.

## Conventions

- Imports use explicit `.ts` extensions; `tsconfig` has `erasableSyntaxOnly` and `verbatimModuleSyntax`, so no
  enums/namespaces/parameter properties and use `import type` for types.
- Icons are pulled from [Lucide](https://lucide.dev) (`lucide-static`) via `layout.ts#lucideIcon` whenever Lucide has
  a suitable icon; only hand-draw an SVG when it does not. Keep the Lucide ISC credit comment in the page.
- HTML is built with template strings; pass user-visible text through `escapeHtml` where it isn't a literal.
- Updating data needs no code changes: append one row per month to all three CSVs (columns
  `Year,Month,short,long,ancillary`; empty cells parse as 0) and new months/years appear automatically.

## Git workflow

- Never work on or commit to `main`. Create a branch before making changes; changes reach `main` only through pull
  requests.
