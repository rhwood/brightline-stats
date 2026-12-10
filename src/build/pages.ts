import {
  type RollingChartOptions,
  type RollingSeries,
  type SeriesFn,
  renderAnnualChart,
  renderChart,
  renderRollingChart,
} from './chart.ts';
import type { Row } from './csv.ts';

export interface SiteData {
  ridership: Row[];
  fare: Row[];
  revenue: Row[];
}

export interface Page {
  /** URL path below the base path, without extension; '' is the home page. */
  path: string;
  /** Navigation label. */
  label: string;
  /** Document title. */
  title: string;
  /** Main content HTML; `base` is the site's base path, e.g. '/' or '/brightline-stats/'. */
  body: (data: SiteData, base: string) => string;
}

export interface NavGroup {
  label: string;
  pages: Page[];
}

export type NavEntry = Page | NavGroup;

export const isGroup = (entry: NavEntry): entry is NavGroup => 'pages' in entry;

const byMonth = '<h3>By month</h3>';
const byYear = '<h3>By year</h3>';

/**
 * Sum of `columns`, leaving out each column's months before its first nonzero month: long
 * distance service started after the data does and is blank, which parses as 0, until then.
 * Undefined when none of the columns has started yet.
 */
export function columnSeries(source: Row[], columns: string[]): SeriesFn {
  const monthIndex = (row: Row): number => row.Year * 12 + row.Month;
  const starts = columns.map((column) => {
    const first = source
      .filter((row) => row[column] > 0)
      .reduce((min, row) => Math.min(min, monthIndex(row)), Infinity);
    return { column, first };
  });
  return (row) => {
    const started = starts.filter(({ first }) => monthIndex(row) >= first);
    return started.length === 0 ? undefined : started.reduce((sum, { column }) => sum + row[column], 0);
  };
}

/** Riders in the row's month summed over `columns`, for weighting another CSV's averages. */
export function ridersIn(data: SiteData, columns: string[]): SeriesFn {
  const riders = new Map(data.ridership.map((row) => [`${row.Year}-${row.Month}`, row]));
  return ({ Year, Month }) => {
    const row = riders.get(`${Year}-${Month}`);
    return row && columns.reduce((sum, column) => sum + row[column], 0);
  };
}

/** What a page or section covers: all trips, or those of one length. */
type Scope = 'overall' | 'short' | 'long';

const scopeNames: Record<Scope, string> = { overall: 'Overall', short: 'Short distance', long: 'Long distance' };

const ridershipColumns = (scope: Scope): string[] => (scope === 'overall' ? ['short', 'long'] : [scope]);
// Brightline reports the overall average fare, which the fare CSV holds in its `ancillary` column.
const fareColumn = (scope: Scope): string => (scope === 'overall' ? 'ancillary' : scope);
const revenueColumns = (scope: Scope): string[] => (scope === 'overall' ? ['short', 'long', 'ancillary'] : [scope]);

// Rounding bases for the y-axes, which have four steps; chosen to keep the labels round numbers.
const RIDERSHIP_BASE = 20000;
const ANNUAL_RIDERSHIP_BASE = 200000;
const FARE_BASE = 10;
const REVENUE_BASE = 4;
const ANNUAL_REVENUE_BASE = 40;

const ridership = (data: SiteData, scope: Scope): string => {
  const title = `${scopeNames[scope]} ridership`;
  const source = data.ridership;
  const seriesFn = columnSeries(source, ridershipColumns(scope));
  return (
    `<h2>${scope === 'overall' ? 'Total Ridership' : 'Ridership'}</h2>` +
    byMonth +
    renderChart({ title, source, seriesFn, base: RIDERSHIP_BASE }) +
    byYear +
    renderAnnualChart({ title, source, seriesFn, kind: 'total', base: ANNUAL_RIDERSHIP_BASE })
  );
};

const fare = (data: SiteData, scope: Scope): string => {
  const title = `${scopeNames[scope]} average fare per passenger`;
  const source = data.fare;
  const seriesFn = columnSeries(source, [fareColumn(scope)]);
  const weightFn = ridersIn(data, ridershipColumns(scope));
  return (
    `<h2>Average Fare per Passenger</h2>` +
    byMonth +
    renderChart({ title, source, seriesFn, base: FARE_BASE, unit: 'dollars' }) +
    byYear +
    renderAnnualChart({ title, source, seriesFn, weightFn, kind: 'average', base: FARE_BASE, unit: 'dollars' })
  );
};

const revenue = (data: SiteData, scope: Scope): string => {
  const title = `${scopeNames[scope]} revenue`;
  const source = data.revenue;
  const seriesFn = columnSeries(source, revenueColumns(scope));
  return (
    `<h2>${scope === 'overall' ? 'Total Revenue' : 'Revenue'}</h2>` +
    byMonth +
    renderChart({ title, source, seriesFn, base: REVENUE_BASE, unit: 'millions' }) +
    byYear +
    renderAnnualChart({ title, source, seriesFn, kind: 'total', base: ANNUAL_REVENUE_BASE, unit: 'millions' })
  );
};

const rollingNames = {
  short: { name: 'Short distance', shortName: 'Short' },
  long: { name: 'Long distance', shortName: 'Long' },
  ancillary: { name: 'Ancillary', shortName: 'Ancillary' },
};

/** Last 12 months of one measure, comparing the CSV's `columns`. */
const rolling = (
  heading: string,
  source: Row[],
  columns: RollingSeries['key'][],
  options: Pick<RollingChartOptions, 'title' | 'base' | 'unit'>,
): string =>
  `<h2>${heading}</h2><h3>Last 12 months</h3>` +
  renderRollingChart({
    ...options,
    source,
    series: columns.map((key) => ({ key, ...rollingNames[key], seriesFn: columnSeries(source, [key]) })),
  });

const notes = (...items: string[]): string =>
  `<h2>Notes</h2><ul class="notes">${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

const links = (primary: [string, string][], secondary: [string, string][]): string =>
  `<p class="actions">${primary.map(([href, text]) => `<a class="button" href="${href}">${text}</a>`).join('')}</p>` +
  `<p class="actions">${secondary.map(([href, text]) => `<a href="${href}">${text}</a>`).join('')}</p>`;

const intro =
  `<p>Brightline operates passenger trains on a single route in Florida. This site visualizes the ridership and ` +
  `revenue data for those trains as provided monthly by Brightline.</p>`;
const longDistanceStart = 'Long distance services started in September 2023.';

const overall: Page = {
  path: '',
  label: 'Overall',
  title: 'Brightline Ridership | Overall',
  body: (data) =>
    `<h1>Overall</h1>` + intro + ridership(data, 'overall') + fare(data, 'overall') + revenue(data, 'overall'),
};

const trip = (scope: 'short' | 'long'): Page => ({
  path: `trip/${scope}`,
  label: scope === 'short' ? 'Short Distance' : 'Long Distance',
  title: `Brightline Ridership | ${scope === 'short' ? 'Short' : 'Long'} Distance Trips`,
  body: (data) =>
    `<h1>${scope === 'short' ? 'Short' : 'Long'} Distance Trips</h1>` +
    ridership(data, scope) +
    fare(data, scope) +
    revenue(data, scope) +
    notes(longDistanceStart),
});

const ridershipPage: Page = {
  path: 'ridership',
  label: 'Ridership',
  title: 'Brightline Ridership | Ridership',
  body: (data) =>
    `<h1>Ridership</h1>` +
    intro +
    ridership(data, 'overall') +
    rolling('Ridership by Trip Length', data.ridership, ['short', 'long'], {
      title: 'Ridership by trip length',
      base: RIDERSHIP_BASE,
    }) +
    notes(longDistanceStart),
};

const faresPage: Page = {
  path: 'fares',
  label: 'Average Fare per Passenger',
  title: 'Brightline Ridership | Average Fare per Passenger',
  body: (data) =>
    `<h1>Average Fare per Passenger</h1>` +
    intro +
    fare(data, 'overall') +
    rolling('Average Fare by Trip Length', data.fare, ['short', 'long'], {
      title: 'Average fare by trip length',
      base: FARE_BASE,
      unit: 'dollars',
    }) +
    notes(longDistanceStart, 'Yearly fares are averages of the monthly fares, weighted by each month&#39;s riders.'),
};

const revenuesPage: Page = {
  path: 'revenues',
  label: 'Revenues',
  title: 'Brightline Ridership | Revenues',
  body: (data) =>
    `<h1>Revenues</h1>` +
    intro +
    revenue(data, 'overall') +
    rolling('Revenue by Source', data.revenue, ['short', 'long', 'ancillary'], {
      title: 'Revenue by source',
      base: REVENUE_BASE,
      unit: 'millions',
    }) +
    notes(longDistanceStart),
};

const csv = (name: string): string => `https://github.com/rhwood/brightline-stats/blob/main/src/monthly-${name}.csv`;

const sources: Page = {
  path: 'sources',
  label: 'Sources',
  title: 'Brightline Ridership | Sources',
  body: () =>
    `<h1>Sources</h1>` +
    `<p>The data for this visualizer is sourced from Brightline, which periodically provides updated ridership and ` +
    `revenue statistics.</p>` +
    `<p>Brightline publishes this data monthly as PDF reports. The data from these PDF reports are copied by hand ` +
    `into CSV files which are used to produce the graphs in this visualizer.</p>` +
    links(
      [
        [csv('ridership'), 'Ridership CSV Data'],
        [csv('fare'), 'Fares CSV Data'],
        [csv('revenue'), 'Revenue CSV Data'],
      ],
      [
        ['https://www.gobrightline.com/investor-relations', 'Investor Reports'],
        ['https://www.gobrightline.com', 'Brightline'],
      ],
    ),
};

const support: Page = {
  path: 'support',
  label: 'Support',
  title: 'Brightline Ridership | Support',
  body: () =>
    `<h1>Support</h1>` +
    `<p>This site is not affiliated with Brightline.</p>` +
    `<p>This site was built as much to learn and practice the underlying techniques as to provide a visualization ` +
    `for publicly provided data available elsewhere. Please report any issues on GitHub.</p>` +
    `<p>Made by 🤖 prompted by ✋ with ❤️ and ☕️ in Herndon, Virginia.</p>` +
    links(
      [['https://github.com/rhwood/brightline-stats/issues', 'GitHub Issues']],
      [
        ['https://www.gobrightline.com', 'Brightline'],
        ['https://en.wikipedia.org/wiki/Brightline', 'Wikipedia'],
      ],
    ),
};

/** Navigation, in display order. */
export const nav: NavEntry[] = [
  overall,
  { label: 'Trip Length', pages: [trip('short'), trip('long')] },
  ridershipPage,
  faresPage,
  revenuesPage,
  sources,
  support,
];

export const pages: Page[] = nav.flatMap((entry) => (isGroup(entry) ? entry.pages : [entry]));

export const notFound: Page = {
  path: '404',
  label: '',
  title: 'Brightline Ridership | Page Not Found',
  body: (_data, base) =>
    `<h1>404 Page not found</h1>` +
    `<p>We didn&#39;t find a page that matches the address you navigated to.</p>` +
    `<p class="actions"><a class="button" href="${base}">Take me home</a></p>`,
};
