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

const byKey = new Map();
for (const file of [...files(resolve(root, 'shared/i18n'))].sort()) {
  if (!/[\\/](?:web|mobile)[\\/]|[\\/](?:language|native)\.ts$/.test(file)) continue;
  const feature = relative(root, file).replaceAll('\\', '/');
  const tree = parseAst(readFileSync(file, 'utf8'), { lang: 'ts' }, file);
  function catalogProperty(node) {
    if (!node?.type) return;
    if (node.type === 'Property' && node.key.type === 'Literal' && node.value.type === 'ArrayExpression') {
      const key = node.key.value;
      const record = byKey.get(key) ?? { catalogs: [], sources: [] };
      record.catalogs.push(feature);
      byKey.set(key, record);
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(catalogProperty); else catalogProperty(child);
    }
  }
  catalogProperty(tree);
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
for (const dir of ['src', 'mobile/src', 'worker']) {
  for (const path of files(resolve(root, dir))) {
    if (!/\.tsx?$/.test(path)) continue;
    const file = relative(root, path).replaceAll('\\', '/');
    if (file.startsWith('mobile/src/dev/')) continue;
    const source = readFileSync(path, 'utf8');
    const lineStarts = [0];
    for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
    function visit(node) {
      if (!node?.type) return;
      if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && ['t', 'translateUi', 'translate'].includes(node.callee.name)) {
        const key = node.arguments[node.callee.name === 'translate' ? 1 : 0];
        if (key?.type === 'Literal' && typeof key.value === 'string' && !byKey.has(key.value)) unresolvedCalls.push({file, key: key.value});
      }
      if (typeof node.value === 'string' && byKey.has(node.value)) {
        let low = 0, high = lineStarts.length;
        while (low + 1 < high) {
          const mid = (low + high) >>> 1;
          if (lineStarts[mid] <= node.start) low = mid; else high = mid;
        }
        record(node.value, file, low + 1);
      }
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) child.forEach(visit); else visit(child);
      }
    }
    visit(parseAst(source, { lang: file.endsWith('tsx') ? 'tsx' : 'ts' }, file));
  }
}

const rows = [...byKey].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const keys = Object.fromEntries(rows.map(([key, row]) => [key, { ...row, sources: [...new Set(row.sources)].sort() }]));
console.log(JSON.stringify({ keyCount: rows.length, unresolvedCalls, keysWithoutStaticSite: rows.filter(([, row]) => !row.sources.length).map(([key]) => key), keys, inspectedPresentationLiterals: presentation }));
if (unresolvedCalls.length) {
  console.error('Static translation calls lacking a bundled row:', unresolvedCalls);
  process.exitCode = 1;
}
