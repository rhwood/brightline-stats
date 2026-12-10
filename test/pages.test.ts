import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Row } from '../src/build/csv.ts';
import { columnSeries, ridersIn } from '../src/build/pages.ts';

describe('columnSeries', () => {
  const source: Row[] = [
    { Year: 2023, Month: 7, short: 40, long: 0 },
    { Year: 2023, Month: 8, short: 50, long: 0 },
    { Year: 2023, Month: 9, short: 30, long: 20 },
    { Year: 2023, Month: 10, short: 35, long: 0 },
  ];
  const values = (columns: string[]): (number | undefined)[] => source.map(columnSeries(source, columns));

  test('leaves out the months before a column starts but keeps later zeros', () => {
    assert.deepEqual(values(['long']), [undefined, undefined, 20, 0]);
  });

  test('sums the columns that have started', () => {
    assert.deepEqual(values(['short', 'long']), [40, 50, 50, 35]);
  });

  test('has no data for a column that never had any', () => {
    assert.deepEqual(values(['none']), [undefined, undefined, undefined, undefined]);
  });
});

test('ridersIn finds the riders in the same month of the ridership data', () => {
  const data = { ridership: [{ Year: 2026, Month: 9, short: 10, long: 20 }], fare: [], revenue: [] };
  const september = { Year: 2026, Month: 9, short: 22.35 };
  assert.equal(ridersIn(data, ['short', 'long'])(september), 30);
  assert.equal(ridersIn(data, ['long'])(september), 20);
  assert.equal(ridersIn(data, ['long'])({ Year: 2026, Month: 10 }), undefined);
});
