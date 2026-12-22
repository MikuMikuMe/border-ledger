import { appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Skip heavy native jobs only when every changed path is on the proven
// web-only allowlist below; anything else (shared, general src/tests,
// configs, padded or backslashed names) keeps full validation, matched
// exactly as git emits them.
const WEB_ONLY_PREFIXES = [
  'public/',
];
const WEB_ONLY_FILES = new Set([
  'index.html',
  'src/App.tsx',
  'src/styles.css',
  'src/main.tsx',
  'src/public-fx.ts',
  'tests/landing-page.test.ts',
  'tests/public-currency-explorer.test.ts',
]);

function isUnsafePath(path) {
  return typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\') || path.split('/').includes('..') || path !== path.trim();
}

function isWebOnlyPath(path) {
  if (isUnsafePath(path)) return false;
  if (path.startsWith('public/.well-known/')) return false;
  if (WEB_ONLY_FILES.has(path)) return true;
  if (WEB_ONLY_PREFIXES.some((prefix) => path.startsWith(prefix))) return true;
  return false;
}

function bucketFor(path) {
  if (isWebOnlyPath(path)) return 'webPaths';
  if (isUnsafePath(path)) return 'unknownPaths';
  return 'appPaths';
}

export function classifyChangedPaths(changedPaths) {
  const result = { needsAndroid: true, webOnly: false, reason: 'no-changed-paths', appPaths: [], webPaths: [], unknownPaths: [] };
  if (!Array.isArray(changedPaths) || changedPaths.length === 0) return result;
  for (const entry of changedPaths) {
    const path = typeof entry === 'string' ? entry : '';
    result[bucketFor(path)].push(path);
  }
  if (result.appPaths.length > 0) result.reason = 'app-change';
  else if (result.unknownPaths.length > 0) result.reason = 'unknown-change';
  else if (result.webPaths.length > 0) {
    result.needsAndroid = false;
    result.webOnly = true;
    result.reason = 'web-only-change';
  }
  return result;
}

// Parses `git diff --no-renames --name-only -z` output. With --no-renames a
// rename shows up as a delete of the old path plus an add of the new path, so
// both sides are classified and a cross-boundary rename forces full
// validation without any rename parser. Tokens are kept exactly as emitted.
export function parseChangedPathsFromDiffZ(output) {
  return String(output).split('\0').filter(Boolean);
}

function diffChangedPaths(baseSha, headSha) {
  const output = execFileSync(
    'git',
    ['diff', '--no-renames', '--name-only', '-z', `${baseSha}...${headSha}`],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return parseChangedPathsFromDiffZ(output);
}

function writeOutputs(values) {
  const output = Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output, 'utf8');
  else process.stdout.write(output);
}

function decide(needsAndroid, reason) {
  writeOutputs({ needs_android: needsAndroid, reason });
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    if (process.env.EVENT_NAME !== 'pull_request') {
      decide(true, 'not-a-pull-request');
    } else {
      const baseSha = process.env.BASE_SHA ?? '';
      const headSha = process.env.HEAD_SHA ?? '';
      if (!/^[0-9a-f]{40}$/i.test(baseSha) || !/^[0-9a-f]{40}$/i.test(headSha)) {
        decide(true, 'missing-diff-shas');
      } else {
        const classification = classifyChangedPaths(diffChangedPaths(baseSha, headSha));
        decide(classification.needsAndroid, classification.reason);
      }
    }
  } catch {
    // Fail closed: any diff or parse error keeps full validation.
    decide(true, 'classifier-error');
  }
}
