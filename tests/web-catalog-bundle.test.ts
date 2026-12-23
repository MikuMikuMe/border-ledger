import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {parseSync} from 'vite';
import {expect, it} from 'vitest';
import {catalogRows} from '../shared/i18n';
import mobile from '../shared/i18n/mobile';
import native from '../shared/i18n/native';
import web from '../shared/i18n/web';
import {languageRows} from '../shared/i18n/language';
import {reachableRows, webSource} from '../shared/i18n/web-bundle';

function collect(value: unknown, found: Set<string>): void {
  if (Array.isArray(value)) return value.forEach(item => collect(item, found));
  if (!value || typeof value !== 'object') return;
  const node = value as Record<string, unknown>;
  if (node.type === 'Literal' && typeof node.value === 'string') found.add(node.value);
  if (node.type === 'TemplateElement') found.add((node.value as {cooked: string}).cooked);
  collect(Object.values(node), found);
}

// Reads literals with a parser, so a quoting or escaping gap in the build step fails here.
function literals(folder: string): Set<string> {
  const found = new Set<string>();
  for (const name of readdirSync(folder, {recursive: true, encoding: 'utf8'})) {
    const path = join(folder, name);
    if (!/\.tsx?$/.test(name) || /i18n[\\/](mobile|native)/.test(path)) continue;
    const {program, errors} = parseSync(path, readFileSync(path, 'utf8'));
    expect(errors, path).toEqual([]);
    collect(program, found);
  }
  return found;
}

it('keeps every translation the web or its server can name, and drops the rest', () => {
  const source = webSource(process.cwd());
  const kept = {...web, ...languageRows, ...reachableRows(mobile, source), ...reachableRows(native, source)};
  const named = ['src', 'shared', 'worker'].flatMap(folder => [...literals(folder)]).filter(text => Object.hasOwn(catalogRows, text));
  expect(named.length).toBeGreaterThan(1000);
  expect(named.filter(text => !Object.hasOwn(kept, text))).toEqual([]);
  expect(Object.keys(kept).length).toBeLessThan(Object.keys(catalogRows).length);
});

it('matches keys written with escapes', () => {
  const rows = {"Can't load": ['a'], 'Loading\u2026': ['b'], 'Android only': ['c']};
  expect(Object.keys(reachableRows(rows, String.raw`t('Can\'t load'); t("Loading\u2026")`))).toEqual(["Can't load", 'Loading\u2026']);
});
