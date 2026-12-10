import type { Row } from './csv.ts';

/** Picks the value to plot from one CSV row; `undefined` means there is no data for that month. */
export type SeriesFn = (row: Row) => number | undefined;

export interface Point {
  name: number;
  x: number;
  y: number;
}

export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The year every colour slot is counted from, so a year has the same colour on every page. */
export const FIRST_COLOR_YEAR = 2023;
/** Number of colour slots defined in styles.css (`.c0` … `.c7`). */
export const COLOR_SLOTS = 8;
/**
 * Most years a monthly chart shows (the latest ones). Kept below COLOR_SLOTS so the years in
 * one chart never share a colour while every year keeps one colour on every page.
 */
export const MONTHLY_YEARS = 7;

/** Distinct years in the source, in source order. */
export const getYears = (source: Row[]): number[] => [...new Set(source.map((row) => row.Year))];

/** One point per month of `year` that has data. */
export const getMonthlyData = (source: Row[], year: number, yFn: SeriesFn): Point[] =>
  source.flatMap((row) => {
    const y = row.Year === year ? yFn(row) : undefined;
    return y === undefined ? [] : [{ name: row.Year, x: row.Month, y }];
  });

/**
 * Five evenly spaced y-axis ticks spanning every value in the source, rounded out to a multiple
 * of `base`. Months without data are ignored; with no data at all the ticks run from 0 to `base`.
 */
export const getRange = (source: Row[], nFn: SeriesFn, base: number = 1000): number[] => {
  let max = 0;
  let min = Number.MAX_SAFE_INTEGER;
  for (const row of source) {
    const n = nFn(row);
    if (n === undefined) {
      continue;
    }
    max = max < n ? n : max;
    min = min > n ? n : min;
  }
  if (min > max) {
    min = 0;
    max = base;
  }
  max = Math.ceil(max / base) * base;
  min = Math.floor(min / base) * base;
  const segments = 4;
  return Array.from({ length: segments + 1 }, (_e, i) => min + ((max - min) / segments) * i);
};

export const colorSlot = (year: number): number =>
  (((year - FIRST_COLOR_YEAR) % COLOR_SLOTS) + COLOR_SLOTS) % COLOR_SLOTS;

/** What a chart's values are: a count of riders, dollars, or millions of dollars. */
export type Unit = 'riders' | 'dollars' | 'millions';

const fixed = (n: number, digits: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const formatValue = (y: number, unit: Unit): string => {
  switch (unit) {
    case 'riders':
      return fixed(y, 0);
    case 'dollars':
      return `$${fixed(y, 2)}`;
    case 'millions':
      return `$${fixed(y, 1)} million`;
  }
};

/** Axis label: like formatValue, but short and without needless decimals. */
export const formatTick = (t: number, unit: Unit): string => {
  const text = t.toLocaleString('en-US', { maximumFractionDigits: 2 });
  switch (unit) {
    case 'riders':
      return text;
    case 'dollars':
      return `$${Number.isInteger(t) ? text : fixed(t, 2)}`;
    case 'millions':
      return `$${text}M`;
  }
};

const htmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => htmlEntities[c]);

export interface ChartOptions {
  /** Short description used for the SVG label and table caption, e.g. "Short distance ridership". */
  title: string;
  source: Row[];
  seriesFn: SeriesFn;
  /** Rounding base for the y-axis range. */
  base?: number;
  unit?: Unit;
}

// Chart geometry, in SVG viewBox units.
const WIDTH = 640;
const HEIGHT = 300;
const MARGIN = { top: 16, right: 72, bottom: 36, left: 72 }; // right: room for the labels at the ends of lines
const ANNUAL_MARGIN = { top: 16, right: 16, bottom: 56, left: 72 };
const INSET = 12; // keeps the first and last month's points off the plot edges
const PLOT_W = WIDTH - MARGIN.left - MARGIN.right;
const PLOT_H = HEIGHT - MARGIN.top - MARGIN.bottom;

const round = (n: number): number => Math.round(n * 10) / 10;

const percentChange = (value: number, previous: number | undefined): number | undefined =>
  previous === undefined || previous === 0 ? undefined : ((value - previous) / previous) * 100;

/**
 * Tooltip lines for one month: the percent change from the same month a year earlier and from
 * the month before (December of the previous year for January). A comparison is left out when
 * the earlier month has no data or is 0.
 */
export function monthlyChanges(source: Row[], seriesFn: SeriesFn, year: number, month: number): string[] {
  const valueAt = (y: number, m: number): number | undefined => {
    const row = source.find((r) => r.Year === y && r.Month === m);
    return row ? seriesFn(row) : undefined;
  };
  const value = valueAt(year, month);
  if (value === undefined) {
    return [];
  }
  const [prevYear, prevMonth] = month === 1 ? [year - 1, 12] : [year, month - 1];
  const lines: string[] = [];
  const yoy = percentChange(value, valueAt(year - 1, month));
  if (yoy !== undefined) {
    lines.push(`${formatChange(yoy)} vs ${months[month - 1]} ${year - 1}`);
  }
  const mom = percentChange(value, valueAt(prevYear, prevMonth));
  if (mom !== undefined) {
    lines.push(`${formatChange(mom)} vs ${months[prevMonth - 1]} ${prevYear}`);
  }
  return lines;
}

/** Joins tooltip lines for a data attribute; main.ts splits them on newlines. */
const tooltipLines = (lines: string[]): string => lines.join('&#10;');

/** Grid lines with y-axis labels, and the x-axis line with its labels, for the monthly charts. */
const renderAxes = (
  ticks: number[],
  yPos: (value: number) => number,
  unit: Unit,
  labels: { text: string; x: number }[],
): string => {
  const right = WIDTH - MARGIN.right;
  const baseline = HEIGHT - MARGIN.bottom;
  const grid = ticks.map((t) => {
    const y = yPos(t);
    return (
      `<line class="grid" x1="${MARGIN.left}" x2="${right}" y1="${y}" y2="${y}"/>` +
      `<text class="tick" x="${MARGIN.left - 8}" y="${y}" text-anchor="end" dominant-baseline="middle">` +
      `${formatTick(t, unit)}</text>`
    );
  });
  const xLabels = labels.map(
    ({ text, x }) => `<text class="tick" x="${x}" y="${baseline + 24}" text-anchor="middle">${text}</text>`,
  );
  return (
    grid.join('') +
    `<line class="axis" x1="${MARGIN.left}" x2="${right}" y1="${baseline}" y2="${baseline}"/>` +
    xLabels.join('')
  );
};

/** Render one multi-year monthly line chart, with legend and data table, as static HTML. */
export function renderChart({ title, source, seriesFn, base = 1000, unit = 'riders' }: ChartOptions): string {
  const years = getYears(source)
    .filter((year) => getMonthlyData(source, year, seriesFn).length > 0)
    .slice(-MONTHLY_YEARS);
  const ticks = getRange(
    source.filter((row) => years.includes(row.Year)),
    seriesFn,
    base,
  );
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const span = hi - lo || 1;
  const xPos = (month: number): number =>
    round(MARGIN.left + INSET + ((month - 1) * (PLOT_W - 2 * INSET)) / (months.length - 1));
  const yPos = (value: number): number => round(MARGIN.top + (1 - (value - lo) / span) * PLOT_H);
  const series = years.map((year) => ({
    year,
    slot: colorSlot(year),
    points: getMonthlyData(source, year, seriesFn).sort((a, b) => a.x - b.x),
  }));

  const legend = series
    .map(({ year, slot }) => `<li class="c${slot}"><span class="swatch"></span>${year}</li>`)
    .join('');

  const axes = renderAxes(
    ticks,
    yPos,
    unit,
    months.map((text, i) => ({ text, x: xPos(i + 1) })),
  );

  const lines = series
    .map(({ year, slot, points }) => {
      // Start a new segment after a gap so no line is drawn across months without data.
      const d = points
        .map((p, i) => `${i === 0 || p.x !== points[i - 1].x + 1 ? 'M' : 'L'}${xPos(p.x)} ${yPos(p.y)}`)
        .join('');
      const dots = points
        .map(
          (p) =>
            `<circle cx="${xPos(p.x)}" cy="${yPos(p.y)}" r="4" ` +
            `data-l="${months[p.x - 1]} ${year}" data-v="${formatValue(p.y, unit)}" ` +
            `data-d="${tooltipLines(monthlyChanges(source, seriesFn, year, p.x))}"/>`,
        )
        .join('');
      return `<g class="series c${slot}"><path d="${d}"/>${dots}</g>`;
    })
    .join('');

  // Name the latest year at the end of its line, so it can be found without relying on colour.
  const latest = series[series.length - 1];
  const lastPoint = latest?.points[latest.points.length - 1];
  const endLabel = lastPoint
    ? `<text class="end-label" x="${xPos(lastPoint.x) + 9}" y="${yPos(lastPoint.y)}" dominant-baseline="middle">` +
      `${latest.year}</text>`
    : '';

  const rows = months
    .map((m, i) => {
      const cells = series
        .map(({ points }) => {
          const point = points.find((p) => p.x === i + 1);
          if (!point) {
            return '<td></td>';
          }
          const changes = monthlyChanges(source, seriesFn, point.name, point.x);
          return `<td>${formatValue(point.y, unit)}${changes.map((c) => `<small>${c}</small>`).join('')}</td>`;
        })
        .join('');
      return `<tr><th scope="row">${m}</th>${cells}</tr>`;
    })
    .join('');
  const head = series.map(({ year }) => `<th scope="col">${year}</th>`).join('');
  const label = escapeHtml(title);

  return (
    `<figure class="chart">` +
    `<ul class="legend" aria-hidden="true">${legend}</ul>` +
    `<div class="plot">` +
    `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${label} by month, ` +
    `${years.join(', ')}. The data table below lists every value.">` +
    `${axes}${lines}${endLabel}</svg>` +
    `<div class="tip" hidden></div>` +
    `</div>` +
    `<details class="data"><summary>Data table<span class="visually-hidden">: ${label} by month</span></summary>` +
    `<div class="table-wrap"><table><caption>${label}</caption>` +
    `<thead><tr><th scope="col">Month</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>` +
    `</details>` +
    `</figure>`
  );
}

export interface RollingSeries {
  /** CSS class that gives the line its colour. */
  key: 'short' | 'long' | 'ancillary';
  /** Name in the legend, tooltips and data table. */
  name: string;
  /** Name at the end of the line, where space is short. */
  shortName: string;
  seriesFn: SeriesFn;
}

export interface RollingChartOptions {
  title: string;
  source: Row[];
  series: RollingSeries[];
  /** Rounding base for the y-axis range. */
  base?: number;
  unit?: Unit;
}

/** Render a line chart of the latest 12 months with one line per series, with legend and data table. */
export function renderRollingChart({
  title,
  source,
  series,
  base = 1000,
  unit = 'riders',
}: RollingChartOptions): string {
  // Months are counted from year 0, so a window that spans two years is consecutive numbers.
  const monthIndex = (row: Row): number => row.Year * 12 + row.Month - 1;
  const last = source.reduce((max, row) => Math.max(max, monthIndex(row)), 0);
  const first = last - 11;
  const recent = source.filter((row) => monthIndex(row) >= first).sort((a, b) => monthIndex(a) - monthIndex(b));
  const lines = series.map((line) => ({
    ...line,
    points: recent.flatMap((row) => {
      const y = line.seriesFn(row);
      return y === undefined ? [] : [{ x: monthIndex(row), y }];
    }),
  }));
  const plotted: Row[] = lines.flatMap(({ points }) => points.map(({ y }) => ({ Year: 0, Month: 0, y })));
  const ticks = getRange(plotted, (row) => row.y, base);
  const lo = ticks[0];
  const span = ticks[ticks.length - 1] - lo || 1;
  const xPos = (index: number): number =>
    round(MARGIN.left + INSET + ((index - first) * (PLOT_W - 2 * INSET)) / (months.length - 1));
  const yPos = (value: number): number => round(MARGIN.top + (1 - (value - lo) / span) * PLOT_H);
  const monthName = (index: number): string => `${months[index % 12]} ${Math.floor(index / 12)}`;
  const label = escapeHtml(title);

  const axisLabels = recent.map((row) => ({ text: months[row.Month - 1], x: xPos(monthIndex(row)) }));
  const legend = lines
    .map(({ key, name }) => `<li class="${key}"><span class="swatch"></span>${escapeHtml(name)}</li>`)
    .join('');
  const drawn = lines
    .map(({ key, name, shortName, points }) => {
      const d = points
        .map((p, i) => `${i === 0 || p.x !== points[i - 1].x + 1 ? 'M' : 'L'}${xPos(p.x)} ${yPos(p.y)}`)
        .join('');
      const dots = points
        .map(
          (p) =>
            `<circle cx="${xPos(p.x)}" cy="${yPos(p.y)}" r="4" ` +
            `data-l="${escapeHtml(name)}, ${monthName(p.x)}" data-v="${formatValue(p.y, unit)}"/>`,
        )
        .join('');
      const end = points[points.length - 1];
      // Name each line at its end, so the lines can be told apart without relying on colour.
      const endLabel = end
        ? `<text class="end-label" x="${xPos(end.x) + 9}" y="${yPos(end.y)}" dominant-baseline="middle">` +
          `${escapeHtml(shortName)}</text>`
        : '';
      return `<g class="series ${key}"><path d="${d}"/>${dots}</g>${endLabel}`;
    })
    .join('');
  const rows = recent
    .map((row) => {
      const cells = lines.map(({ points }) => {
        const point = points.find((p) => p.x === monthIndex(row));
        return `<td>${point ? formatValue(point.y, unit) : ''}</td>`;
      });
      return `<tr><th scope="row">${monthName(monthIndex(row))}</th>${cells.join('')}</tr>`;
    })
    .join('');
  const head = lines.map(({ name }) => `<th scope="col">${escapeHtml(name)}</th>`).join('');

  return (
    `<figure class="chart">` +
    `<ul class="legend" aria-hidden="true">${legend}</ul>` +
    `<div class="plot">` +
    `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${label}, last 12 months. ` +
    `The data table below lists every value.">` +
    `${renderAxes(ticks, yPos, unit, axisLabels)}${drawn}</svg>` +
    `<div class="tip" hidden></div>` +
    `</div>` +
    `<details class="data"><summary>Data table<span class="visually-hidden">: ${label}, last 12 months</span></summary>` +
    `<div class="table-wrap"><table><caption>${label}</caption>` +
    `<thead><tr><th scope="col">Month</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>` +
    `</details>` +
    `</figure>`
  );
}

/** How a year's monthly values combine: summed (ridership, revenue) or averaged (fares). */
export type AnnualKind = 'total' | 'average';

export interface AnnualPoint {
  year: number;
  value: number;
  /** Months with a value. */
  months: number[];
  /** True when the year has fewer than 12 months with a value. */
  partial: boolean;
  /**
   * Percent change from the previous year over the months both years have. Undefined for the
   * first year or when the previous year has nothing to compare.
   */
  change?: number;
  /** Months that both this year and the previous year have; `change` covers only these. */
  sharedMonths: number[];
}

/**
 * One value per year over the months that have a value; a year with no values is left out.
 * Averages count each month by its `weightFn`, e.g. fares by that month's riders; a month
 * without a weight is left out.
 */
export function getAnnual(
  source: Row[],
  seriesFn: SeriesFn,
  kind: AnnualKind,
  weightFn: SeriesFn = () => 1,
): AnnualPoint[] {
  const monthsOf = (year: number): Map<number, { value: number; weight: number }> =>
    new Map(
      source.flatMap((row) => {
        const value = row.Year === year ? seriesFn(row) : undefined;
        const weight = kind === 'average' ? weightFn(row) : 1;
        return value === undefined || !weight ? [] : [[row.Month, { value, weight }]];
      }),
    );
  const combine = (points: Map<number, { value: number; weight: number }>, included: number[]): number => {
    let sum = 0;
    let weights = 0;
    for (const [month, { value, weight }] of points) {
      if (included.includes(month)) {
        sum += value * weight;
        weights += weight;
      }
    }
    return kind === 'total' ? sum : sum / weights;
  };
  const result: AnnualPoint[] = [];
  for (const year of getYears(source)) {
    const current = monthsOf(year);
    if (current.size === 0) {
      continue;
    }
    const previous = monthsOf(year - 1);
    const yearMonths = [...current.keys()];
    const sharedMonths = yearMonths.filter((month) => previous.has(month));
    result.push({
      year,
      value: combine(current, yearMonths),
      months: yearMonths,
      partial: yearMonths.length < 12,
      change:
        sharedMonths.length === 0
          ? undefined
          : percentChange(combine(current, sharedMonths), combine(previous, sharedMonths)),
      sharedMonths,
    });
  }
  return result;
}

/** Month span of a partial year, e.g. "Jan–Oct". */
export const monthSpan = (monthList: number[]): string => {
  const first = months[Math.min(...monthList) - 1];
  const last = months[Math.max(...monthList) - 1];
  return first === last ? first : `${first}–${last}`;
};

/** Months named for a comparison: a span when consecutive ("Jan–Oct"), otherwise listed ("Jan, Mar"). */
export const monthList = (monthNumbers: number[]): string => {
  const sorted = [...monthNumbers].sort((a, b) => a - b);
  const consecutive = sorted.every((m, i) => i === 0 || m === sorted[i - 1] + 1);
  return consecutive ? monthSpan(sorted) : sorted.map((m) => months[m - 1]).join(', ');
};

/** "+12.4%" / "−3.1%"; uses a true minus sign. */
export const formatChange = (change: number): string => {
  const text = fixed(Math.abs(change), 1);
  const sign = text === '0.0' ? '±' : change > 0 ? '+' : '−';
  return `${sign}${text}%`;
};

export interface AnnualChartOptions {
  title: string;
  source: Row[];
  seriesFn: SeriesFn;
  kind: AnnualKind;
  /** Rounding base for the y-axis maximum. */
  base?: number;
  unit?: Unit;
  /** For averages, how much each month counts; every month counts the same without it. */
  weightFn?: SeriesFn;
}

/**
 * Render a line chart of yearly totals or averages; each point's tooltip gives the change from
 * the year before, over the months both years have. A year without all 12 months is labelled with the months it covers, and when
 * it is the latest year (still in progress) it gets a hollow point and a dashed segment.
 */
export function renderAnnualChart({
  title,
  source,
  seriesFn,
  kind,
  base = 1000,
  unit = 'riders',
  weightFn,
}: AnnualChartOptions): string {
  const items = getAnnual(source, seriesFn, kind, weightFn);
  const plotW = WIDTH - ANNUAL_MARGIN.left - ANNUAL_MARGIN.right;
  const plotH = HEIGHT - ANNUAL_MARGIN.top - ANNUAL_MARGIN.bottom;
  const values = items.map((item) => item.value);
  const lo = values.length > 0 ? Math.floor(Math.min(...values) / base) * base : 0;
  const top = values.length > 0 ? Math.ceil(Math.max(...values) / base) * base : base;
  const hi = top > lo ? top : lo + base;
  const ticks = Array.from({ length: 5 }, (_e, i) => lo + ((hi - lo) / 4) * i);
  const span = hi - lo; // never 0: hi is above lo
  const yPos = (value: number): number => round(ANNUAL_MARGIN.top + (1 - (value - lo) / span) * plotH);
  const band = plotW / Math.max(items.length, 1);
  const xPos = (i: number): number => round(ANNUAL_MARGIN.left + band * (i + 0.5));
  const baseline = HEIGHT - ANNUAL_MARGIN.bottom;
  const compareText = ({ year, months, change, sharedMonths }: AnnualPoint): string => {
    if (change === undefined) {
      return '';
    }
    const shared = sharedMonths.length === 12 ? '' : `${monthList(sharedMonths)} `;
    // Say so when the change leaves out some of this year's months, e.g. 2024 against Apr–Dec 2023.
    const only = sharedMonths.length < months.length ? ` in ${shared.trim()}` : '';
    return `${formatChange(change)}${only} vs ${shared}${year - 1}`;
  };

  const grid = ticks
    .map((t) => {
      const y = yPos(t);
      return (
        `<line class="grid" x1="${ANNUAL_MARGIN.left}" x2="${WIDTH - ANNUAL_MARGIN.right}" y1="${y}" y2="${y}"/>` +
        `<text class="tick" x="${ANNUAL_MARGIN.left - 8}" y="${y}" text-anchor="end" dominant-baseline="middle">` +
        `${formatTick(t, unit)}</text>`
      );
    })
    .join('');

  const segment = (from: number, to: number): string =>
    items
      .slice(from, to)
      .map((item, i) => `${i === 0 ? 'M' : 'L'}${xPos(from + i)} ${yPos(item.value)}`)
      .join('');
  const lastFull = items.length > 0 && items[items.length - 1].partial ? items.length - 1 : items.length;
  const line =
    `<path d="${segment(0, lastFull)}"/>` +
    (lastFull < items.length && lastFull > 0
      ? `<path class="partial" d="${segment(lastFull - 1, items.length)}"/>`
      : '');

  const points = items
    .map((item, i) => {
      const x = xPos(i);
      const y = yPos(item.value);
      const label = item.partial ? `${item.year} (${monthList(item.months)})` : `${item.year}`;
      return (
        `<circle${i >= lastFull ? ' class="partial"' : ''} cx="${x}" cy="${y}" r="4" data-l="${label}" ` +
        `data-v="${formatValue(item.value, unit)}" data-d="${compareText(item)}"/>`
      );
    })
    .join('');

  const labels = items
    .map((item, i) => {
      const x = xPos(i);
      return (
        `<text class="tick" x="${x}" y="${baseline + 24}" text-anchor="middle">${item.year}</text>` +
        (item.partial
          ? `<text class="tick" x="${x}" y="${baseline + 46}" text-anchor="middle">${monthList(item.months)}</text>`
          : '')
      );
    })
    .join('');

  const rows = items
    .map(
      (item) =>
        `<tr><th scope="row">${item.year}${item.partial ? ` (${monthList(item.months)})` : ''}</th>` +
        `<td>${formatValue(item.value, unit)}</td><td>${compareText(item)}</td></tr>`,
    )
    .join('');
  const label = escapeHtml(title);
  const what = kind === 'total' ? 'Total' : 'Average';

  return (
    `<figure class="chart">` +
    `<div class="plot" data-nearest="x">` +
    `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${label} by year, ` +
    `${items.map((item) => item.year).join(', ')}. The data table below lists every value.">` +
    `${grid}<line class="axis" x1="${ANNUAL_MARGIN.left}" x2="${WIDTH - ANNUAL_MARGIN.right}" ` +
    `y1="${baseline}" y2="${baseline}"/>${labels}<g class="series cbar">${line}${points}</g></svg>` +
    `<div class="tip" hidden></div>` +
    `</div>` +
    `<details class="data"><summary>Data table<span class="visually-hidden">: ${label} by year</span></summary>` +
    `<div class="table-wrap"><table><caption>${label}</caption>` +
    `<thead><tr><th scope="col">Year</th><th scope="col">${what}</th>` +
    `<th scope="col">Change from previous year</th></tr></thead><tbody>${rows}</tbody></table></div>` +
    `</details>` +
    `</figure>`
  );
}
