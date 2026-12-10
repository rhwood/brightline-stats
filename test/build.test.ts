import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { build, normalizeBase } from '../src/build/build.ts';

const titles: Record<string, string> = {
  'index.html': 'Brightline Ridership | Overall',
  'trip/short.html': 'Brightline Ridership | Short Distance Trips',
  'trip/long.html': 'Brightline Ridership | Long Distance Trips',
  'ridership.html': 'Brightline Ridership | Ridership',
  'fares.html': 'Brightline Ridership | Average Fare per Passenger',
  'revenues.html': 'Brightline Ridership | Revenues',
  'sources.html': 'Brightline Ridership | Sources',
  'support.html': 'Brightline Ridership | Support',
};

describe('build', () => {
  let outDir: string;
  let files: string[];
  const read = (file: string): Promise<string> => readFile(join(outDir, file), 'utf8');

  before(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'brightline-stats-'));
    files = await build({ basePath: 'brightline-stats', outDir });
  });

  after(() => rm(outDir, { recursive: true, force: true }));

  test('normalizes the base path', () => {
    assert.equal(normalizeBase(''), '/');
    assert.equal(normalizeBase('/'), '/');
    assert.equal(normalizeBase('x'), '/x/');
    assert.equal(normalizeBase('/x/'), '/x/');
  });

  test('writes every page, the assets and a 404 page', () => {
    for (const file of [...Object.keys(titles), '404.html', 'app.js', 'app.css', 'images/favicon.png']) {
      assert.ok(files.includes(file), file);
    }
  });

  test('uses the page titles from the old routes', async () => {
    for (const [file, title] of Object.entries(titles)) {
      assert.ok((await read(file)).includes(`<title>${title}</title>`), file);
    }
  });

  test('marks the current page in the navigation and opens Trip Length only on its pages', async () => {
    const short = await read('trip/short.html');
    assert.match(short, /<a href="\/brightline-stats\/trip\/short" aria-current="page">Short Distance<\/a>/);
    assert.match(short, /<details open><summary>Trip Length<\/summary>/);
    const home = await read('index.html');
    assert.match(home, /<a href="\/brightline-stats\/" aria-current="page">Overall<\/a>/);
    assert.match(home, /<details><summary>Trip Length<\/summary>/);
  });

  test('lists the same navigation on every page', async () => {
    const labels = [
      'Overall',
      'Short Distance',
      'Long Distance',
      'Ridership',
      'Average Fare per Passenger',
      'Revenues',
      'Sources',
      'Support',
    ];
    const html = await read('support.html');
    const found = [...html.matchAll(/<li><a href="[^"]+"[^>]*>([^<]+)<\/a><\/li>/g)].map((m) => m[1]);
    assert.deepEqual(found, labels);
  });

  test('has monthly, annual and last-12-months charts where they belong', async () => {
    const tables = (html: string, ending: string): number => html.split(`${ending}</span></summary>`).length - 1;
    for (const [file, measures, rolling] of [
      ['index.html', 3, 0],
      ['trip/short.html', 3, 0],
      ['trip/long.html', 3, 0],
      ['ridership.html', 1, 1],
      ['fares.html', 1, 1],
      ['revenues.html', 1, 1],
      ['sources.html', 0, 0],
    ] as const) {
      const html = await read(file);
      assert.equal(tables(html, ' by month'), measures, file);
      assert.equal(tables(html, ' by year'), measures, file);
      assert.equal(tables(html, ', last 12 months'), rolling, file);
    }
  });

  test('shows nothing for long distance before it started in September 2023', async () => {
    const long = await read('trip/long.html');
    assert.doesNotMatch(long, /data-l="Aug 2023"/);
    for (const value of ['17,578', '\\$84\\.16', '\\$1\\.5 million']) {
      assert.match(long, new RegExp(`data-l="Sep 2023" data-v="${value}" data-d=""`));
    }
    assert.match(long, /<th scope="row">2023 \(Sep–Dec\)<\/th>/);
    const home = await read('index.html');
    assert.match(home, /data-l="Aug 2023" data-v="149,821"/);
  });

  test('uses the reported overall fare, and sums ridership and revenue', async () => {
    const home = await read('index.html');
    assert.match(home, /data-l="Sep 2023" data-v="143,053"/);
    assert.match(home, /data-l="Sep 2023" data-v="\$28.44"/);
    assert.match(home, /data-l="Sep 2023" data-v="\$5.8 million"/);
  });

  test('weights annual fares by riders', async () => {
    const fares = await read('fares.html');
    assert.match(fares, /<th scope="row">2024<\/th><td>\$55.18<\/td>/);
  });

  test('shows ancillary only as revenue', async () => {
    assert.match(await read('revenues.html'), /<li class="ancillary">/);
    for (const file of Object.keys(titles).filter((name) => name !== 'revenues.html')) {
      assert.doesNotMatch(await read(file), /ancillary/i, file);
    }
  });

  test('gives every data table toggle a distinct accessible name', async () => {
    for (const file of Object.keys(titles)) {
      const names = [
        ...(await read(file)).matchAll(/<summary>Data table<span class="visually-hidden">([^<]+)<\/span>/g),
      ].map((m) => m[1]);
      assert.equal(new Set(names).size, names.length, file);
    }
  });

  test('gives each year the same colour in every monthly chart', async () => {
    const colours = new Map<string, string>();
    for (const file of Object.keys(titles)) {
      for (const [, slot, year] of (await read(file)).matchAll(
        /<li class="(c\d)"><span class="swatch"><\/span>(\d{4})<\/li>/g,
      )) {
        assert.equal(colours.get(year) ?? slot, slot, `${year} in ${file}`);
        colours.set(year, slot);
      }
    }
    assert.ok(colours.size > 1);
    assert.equal(new Set(colours.values()).size, colours.size);
  });

  test('links assets and the 404 home link under the base path', async () => {
    const page = await read('404.html');
    assert.ok(page.includes('href="/brightline-stats/app.css?v='));
    assert.ok(page.includes('src="/brightline-stats/app.js?v='));
    assert.ok(page.includes('<a class="button" href="/brightline-stats/">Take me home</a>'));
  });

  test('offers a system, light and dark theme switcher on every page and applies a saved theme before paint', async () => {
    for (const file of [...Object.keys(titles), '404.html']) {
      const html = await read(file);
      assert.match(html, /<div class="theme" role="group" aria-label="Colour theme">/, file);
      const choices = [...html.matchAll(/data-theme-choice="(\w+)" aria-pressed="false"/g)].map((m) => m[1]);
      assert.deepEqual(choices, ['system', 'light', 'dark'], file);
      assert.ok(html.indexOf("localStorage.getItem('theme')") < html.indexOf('</head>'), file);
    }
  });
});
