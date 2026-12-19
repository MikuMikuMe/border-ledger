import { expect, it } from 'vitest';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createFixture } from '../scripts/qa/pulse/fixture.mjs';

const web = await import(pathToFileURL(resolve('scripts/qa/pulse/web.mjs')).href);
const sample = {
  route: 'Transactions', query: 're', focused: true, selectable: true,
  rows: [['Rent', 'Rent']], revision: 9,
};
const expected = {query: 're', rows: sample.rows, revision: 9, previous: 'Food / Groceries'};

it('accepts a matching changed and usable first option', () => {
  expect(web.usableRow(sample, expected)).toBe('Rent');
});

it.each([
  {rows: []}, {rows: [['Rent', 'Missing']]}, {rows: [['Rent', 'Rent'], ['Other', 'Other']]},
  {focused: 'true'}, {selectable: 1}, {route: 'Overview'}, {query: 'r'}, {focused: false}, {selectable: false}, {revision: 8},
])('rejects stale, missing, incorrect or inaccessible results %o', patch => {
  expect(web.usableRow({...sample, ...patch}, expected)).toBeNull();
});

it('rejects an unchanged first result', () => {
  expect(web.usableRow(sample, {...expected, previous: 'Rent'})).toBeNull();
});

it('rejects altered fixture data before creating a browser', async () => {
  const fixture = createFixture({rows: 50, seed: 'baseline'});
  fixture.transactions[0].merchant = '<script>unexpected</script>';
  const host = await import(pathToFileURL(resolve('scripts/qa/pulse/web-host.mjs')).href);
  await expect(host.withWebApp({fixture})).rejects.toThrow('Fixture data or total mismatch');
});
