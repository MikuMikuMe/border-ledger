import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { validateFixture } from './fixture.mjs';

function syntheticApi({accounts, categories, revision, reportingTimezone}) {
  const {accountId: id, accountLabel: name} = accounts[0];
  return new Map([
    ['/api/session', {}],
    ['/api/account/language', {language: 'en', revision}],
    ['/api/accounts', {accounts: [{id, name, institution: 'Example', currency: 'CAD', kind: 'chequing'}]}],
    ['/api/preferences', {reportingTimezone, revision, weekStart: 1}],
    ['/api/transactions', {transactions: []}],
    ['/api/reports/summary', {}],
    ['/api/transactions/manual-matches', {matches: []}],
    ['/api/analysis/ocr/configuration', {configured: false}],
    ['/api/categories', {categories, treeVersion: String(revision)}],
  ]);
}

function securityHeaders() {
  const policy = readFileSync('public/_headers','utf8').match(/Content-Security-Policy:\s*(.+)/i)?.[1];
  if (!policy) throw Error('Missing web security policy');
  return {'Content-Security-Policy': policy};
}

// A task that loads modules through Vite leaves NODE_ENV=development, which would bundle development React.
async function productionBuild() {
  const inherited = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    return await build({
      configFile: 'vite.config.ts', envDir: false, publicDir: false, logLevel: 'error',
      define: {'import.meta.env.VITE_API_BASE_URL': '""'},
      build: {write: false},
    });
  } finally {
    if (inherited === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = inherited;
  }
}

async function localApp(fixture, origin) {
  const {output} = await productionBuild();
  const assets = new Map(output.map(file => ['/' + file.fileName, file.code ?? file.source]));
  assets.set('/theme-boot.js', readFileSync('public/theme-boot.js'));
  const api = syntheticApi(fixture);
  const types = {js: 'text/javascript', css: 'text/css', html: 'text/html', woff2: 'font/woff2'};
  const headers = securityHeaders();
  return route => {
    const request = route.request();
    const {origin: target, pathname} = new URL(request.url());

    if (origin !== target || request.method() !== 'GET') return route.abort();
    if (api.has(pathname)) return route.fulfill({
      json: api.get(pathname), headers: {'X-Ledger-Session': 'synthetic',
        'X-Ledger-User': fixture.owners[0], 'X-Ledger-Id': fixture.ledgers[0].ledgerId},
    });
    const file = pathname === '/app' ? '/index.html' : pathname;
    if (!assets.has(file)) return route.fulfill({status: 404});
    const source = assets.get(file);
    return route.fulfill({headers, contentType: types[file.split('.').at(-1)] ?? 'application/octet-stream',
      body: typeof source === 'string' ? source : Buffer.from(source)});
  };
}

async function ownedBrowser(profile, singleProcess) {
  const bundled = join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core/index.mjs');
  const {chromium} = await import('playwright-core').catch(() => import(pathToFileURL(bundled).href));
  const args = ['--disable-gpu', '--disable-extensions', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'];
  if (singleProcess) args.unshift('--single-process');
  return chromium.launch({channel: 'chrome', headless: true, downloadsPath: profile, args});
}

export async function withWebApp({server, origin, fixture, profile}, run, {singleProcess = true} = {}) {
  validateFixture(fixture);
  const address = server.address();
  if (address?.address !== '127.0.0.1' || origin !== 'http://127.0.0.1:' + address.port) throw Error('Wrong web origin');
  const app = await localApp(fixture, origin);
  const dir = mkdtempSync(resolve(profile, 'web-'));
  let browser;
  try {
    browser = await ownedBrowser(dir, singleProcess);
    const page = await browser.newPage({serviceWorkers: 'block', locale: 'en-CA', viewport: {width: 1440, height: 1080}});
    page.setDefaultTimeout(5000);
    await page.context().route('**/*', app);
    await page.goto(origin + '/app', {waitUntil: 'domcontentloaded', timeout: 30000});
    try { return await run(page); } finally { await page.close(); }
  } finally {
    await browser?.close();
    rmSync(dir, {recursive: true, force: true, maxRetries: 5});
  }
}
