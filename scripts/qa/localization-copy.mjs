import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseAst } from 'rolldown/parseAst';

const uiProperties = new Set('aria-label aria-description aria-roledescription accessibilityLabel accessibilityHint title label subtitle placeholder alt description caption hint emptyMessage errorMessage helperText message heading'.split(' '));
const uiCalls = new Set(['setError', 'setMessage', 'setStatusMessage', 'setNotice', 'alert', 'confirm', 'setCustomValidity', 'announceForAccessibility']);
const meaningful = text => typeof text === 'string' && /\p{L}/u.test(text);

function literalValues(node) {
  if (!node) return [];
  if (node.type === 'Literal') return meaningful(node.value) ? [node.value] : [];
  if (node.type === 'TemplateLiteral') {
    const value = node.quasis.map(part => part.value.cooked).join('{…}');
    return meaningful(value) ? [value] : [];
  }
  if (node.type === 'ConditionalExpression') return [...literalValues(node.consequent), ...literalValues(node.alternate)];
  if (node.type === 'LogicalExpression') return literalValues(node.right);
  if (node.type === 'JSXExpressionContainer') return literalValues(node.expression);
  return [];
}

function visit(node, parent, add) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'JSXText' && meaningful(node.value)) add(node.value);
  if (node.type === 'JSXAttribute' && uiProperties.has(node.name.name)) literalValues(node.value).forEach(add);
  if (node.type === 'JSXExpressionContainer' && parent?.type === 'JSXElement') literalValues(node).forEach(add);
  if (node.type === 'Property' && uiProperties.has(node.key?.name ?? node.key?.value)) literalValues(node.value).forEach(add);
  if (node.type === 'CallExpression' && uiCalls.has(node.callee.name ?? node.callee.property?.name)) node.arguments.flatMap(literalValues).forEach(add);
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(value => visit(value, node, add));
    else if (child && typeof child.type === 'string') visit(child, node, add);
  }
}

// Worker errors are often returned to both clients. Preserve wire codes and operator logs.
function workerMessages(source, add) {
  const sites = /\berror\s*:\s*(['"])([^"'\r\n]+)\1|\bnew (?:RangeError|RequestValidationError)\(\s*(['"])([^"'\r\n]+)\3/g;
  for (const hit of source.matchAll(sites)) {
    const value = hit[2] ?? hit[4];
    if (/\s/.test(value)) add(value);
  }
}

function nativeMessages(source, add) {
  const sites = /(?:\b(?:setTitle|setText|setContentTitle|setContentText|setMessage)\(\s*|\breject\(\s*"[^"]+",\s*|\bandroid:(?:label|contentDescription|text)=)"([^"\r\n]+)"|"[^"\r\n|]*\|([A-Z][a-z][^"\r\n]+)"/g;
  for (const hit of source.matchAll(sites)) {
    const value = hit[1] ?? hit[2];
    if (meaningful(value) && !value.startsWith('@')) add(value);
  }
}

export function collect(file, source) {
  const counts = new Map();
  const add = raw => {
    const value = raw.trim().replace(/\s+/g, ' ');
    counts.set(value, (counts.get(value) ?? 0) + 1);
  };
  if (file.startsWith('android/')) nativeMessages(source, add);
  else if (file.startsWith('worker/')) workerMessages(source, add);
  else if (file.endsWith('.html')) {
    for (const hit of source.matchAll(/<title>([^<]+)<\/title>|name="description"\s+content="([^"]+)"/g)) add(hit[1] ?? hit[2]);
  } else visit(parseAst(source, { lang: file.endsWith('tsx') ? 'tsx' : 'ts' }, file), null, add);
  return Object.fromEntries([...counts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (/\.(?:tsx?|kt|xml)$/.test(entry.name)) yield path;
  }
}

export function inventory(root) {
  const files = ['src', 'mobile/src', 'worker', 'android/app/src/main'].flatMap(dir => [...walk(resolve(root, dir))]);
  files.push(resolve(root, 'index.html'));
  const result = {};
  for (const path of files.sort()) {
    const file = relative(root, path).replaceAll('\\', '/');
    if (file.startsWith('mobile/src/dev/')) continue;
    const entries = collect(file, readFileSync(path, 'utf8'));
    if (Object.keys(entries).length) result[file] = entries;
  }
  return result;
}

export function regressions(current, baseline) {
  const changes = [];
  for (const [file, entries] of Object.entries(current)) {
    for (const [value, count] of Object.entries(entries)) {
      if (count > (baseline[file]?.[value] ?? 0)) changes.push(file + ' — ' + JSON.stringify(value));
    }
  }
  return changes;
}

const root = fileURLToPath(new URL('../../', import.meta.url));
export function checkWorkspace() {
  const baseline = JSON.parse(readFileSync(new URL('./localization-inventory.json', import.meta.url), 'utf8'));
  return regressions(inventory(root), baseline);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const failures = checkWorkspace();
  if (failures.length) {
    console.error('New product copy requires localization:\n' + failures.join('\n'));
    process.exitCode = 1;
  } else console.log('No new hardcoded copy at inspected presentation sites.');
}
