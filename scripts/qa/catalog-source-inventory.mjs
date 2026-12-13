import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'rolldown/parseAst';
import { inventory } from './localization-copy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
function* files(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else yield path;
  }
}

function* children(node) {
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) yield* child;
    else yield child;
  }
}

function walkAst(node, visit) {
  if (!node?.type) return;
  visit(node);
  for (const child of children(node)) walkAst(child, visit);
}

function catalogProperty(node, feature) {
  if (node.type !== 'Property') return;
  if (node.key.type !== 'Literal' || node.value.type !== 'ArrayExpression') return;
  const key = node.key.value;
  const entry = byKey.get(key) ?? { catalogs: [], sources: [] };
  entry.catalogs.push(feature);
  byKey.set(key, entry);
}

const byKey = new Map();
for (const file of [...files(resolve(root, 'shared/i18n'))].sort()) {
  if (!/[\\/](?:web|mobile)[\\/]|[\\/](?:language|native)\.ts$/.test(file)) continue;
  const feature = relative(root, file).replaceAll('\\', '/');
  const tree = parseAst(readFileSync(file, 'utf8'), { lang: 'ts' }, file);
  walkAst(tree, node => catalogProperty(node, feature));
}

const presentation = inventory(root);
const unresolvedCalls = [];
function record(key, file, line) {
  const sources = byKey.get(key)?.sources;
  if (sources) sources.push(line ? file + ':' + line : file);
}
for (const [file, entries] of Object.entries(presentation)) {
  for (const key of Object.keys(entries)) record(key, file);
}

function lineNumber(lineStarts, offset) {
  let low = 0, high = lineStarts.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (lineStarts[mid] <= offset) low = mid;
    else high = mid;
  }
  return low + 1;
}

function translationKey(node) {
  if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') return;
  const name = node.callee.name;
  if (!['t', 'translateUi', 'translate'].includes(name)) return;
  const key = node.arguments[name === 'translate' ? 1 : 0];
  if (key?.type === 'Literal') return key.value;
}

function sourceLines(source) {
  const starts = [0];
  for (const match of source.matchAll(/\n/g)) starts.push(match.index + 1);
  return starts;
}

function recordCall(node, file) {
  const key = translationKey(node);
  if (typeof key === 'string' && !byKey.has(key)) unresolvedCalls.push({ file, key });
}

function inspectSource(file, source) {
  const lineStarts = sourceLines(source);
  const tree = parseAst(source, { lang: file.endsWith('tsx') ? 'tsx' : 'ts' }, file);
  walkAst(tree, node => {
    recordCall(node, file);
    if (typeof node.value === 'string' && byKey.has(node.value)) {
      record(node.value, file, lineNumber(lineStarts, node.start));
    }
  });
}

for (const dir of ['src', 'mobile/src', 'worker']) {
  for (const path of files(resolve(root, dir))) {
    if (!/\.tsx?$/.test(path)) continue;
    const file = relative(root, path).replaceAll('\\', '/');
    if (file.startsWith('mobile/src/dev/')) continue;
    inspectSource(file, readFileSync(path, 'utf8'));
  }
}

const rows = [...byKey].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const keys = Object.fromEntries(rows.map(([key, row]) => [key, { ...row, sources: [...new Set(row.sources)].sort() }]));
console.log(JSON.stringify({ keyCount: rows.length, unresolvedCalls, keysWithoutStaticSite: rows.filter(([, row]) => !row.sources.length).map(([key]) => key), keys, inspectedPresentationLiterals: presentation }));
if (unresolvedCalls.length) {
  console.error('Static translation calls lacking a bundled row:', unresolvedCalls);
  process.exitCode = 1;
}
