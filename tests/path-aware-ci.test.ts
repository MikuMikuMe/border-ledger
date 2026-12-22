import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyChangedPaths, parseChangedPathsFromDiffZ } from '../scripts/classify-pr-changes.mjs';

const readWorkflow = (name: string) =>
  readFileSync(resolve(process.cwd(), '.github/workflows', name), 'utf8');

describe('path-aware PR change classifier', () => {
  it('treats shared changes as full validation, including additive activity labels', () => {
    expect(classifyChangedPaths(['shared/activity-copy.ts'])).toMatchObject({
      needsAndroid: true,
      webOnly: false,
      reason: 'app-change',
    });
    expect(classifyChangedPaths(['shared/core/src/commonMain/kotlin/com/lofuyu/borderledger/core/OwnerSessionCore.kt'])).toMatchObject({
      needsAndroid: true,
      reason: 'app-change',
    });
  });

  it('requires full validation for PR142 (shared copy plus src and tests)', () => {
    // https://github.com/MikuMikuMe/border-ledger/pull/142 touches
    // shared/activity-copy.ts and shared/i18n/web/landing.ts. Expected
    // decision: needs_android=true (full) because shared/** is app-side.
    const pr142 = [
      'index.html',
      'public/favicon.ico',
      'public/pocket.svg',
      'shared/activity-copy.ts',
      'shared/i18n/web/landing.ts',
      'src/App.tsx',
      'src/styles.css',
      'tests/landing-page.test.ts',
    ];
    expect(classifyChangedPaths(pr142)).toMatchObject({ needsAndroid: true, webOnly: false, reason: 'app-change' });
  });

  it('keeps app, dependency, config, CI, and mobile inputs fully validated', () => {
    for (const path of [
      'mobile/src/screens/ActivityOutlet.tsx',
      'android/app/src/main/java/com/lofuyu/borderledger/MainActivity.kt',
      'src/domain/currencies.ts',
      'src/components/BudgetTypes.ts',
      'src/components/ui/palette.ts',
      'contracts/mobile-v1.openapi.yaml',
      'public/.well-known/assetlinks.json',
      'package.json',
      'package-lock.json',
      'mobile/package.json',
      'mobile/package-lock.json',
      'vite.config.ts',
      'tsconfig.json',
      'vitest.config.ts',
      '.github/workflows/android-ci.yml',
      '.github/scripts/run-android-instrumentation.sh',
      'scripts/detect-android-release-change.mjs',
      'scripts/classify-pr-changes.mjs',
      'docs/android-validation.md',
      'android/task17-static-check.ps1',
    ]) {
      expect(classifyChangedPaths([path]), path).toMatchObject({ needsAndroid: true, webOnly: false });
    }
  });

  it('does not allowlist src, docs, worker, tests, ai-egress, or arbitrary markdown wholesale', () => {
    for (const paths of [
      ['src/components/BudgetTypes.ts'],
      ['src/domain/currencies.ts'],
      ['src/other.tsx'],
      ['worker/index.ts'],
      ['worker/migrations/0018-fx-snapshots.sql'],
      ['ai-egress/Dockerfile'],
      ['tests/worker-route.test.ts'],
      ['tests/other.test.ts'],
      ['docs/android-validation.md'],
      ['docs/anything.md'],
      ['README.md'],
      ['worker/README.md'],
    ]) {
      expect(classifyChangedPaths(paths), paths.join(', ')).toMatchObject({ needsAndroid: true, webOnly: false });
    }
  });

  it('excludes deployment configs from web-only allowlist', () => {
    for (const path of ['wrangler.jsonc', 'wrangler.ai-egress.jsonc']) {
      expect(classifyChangedPaths([path]), path).toMatchObject({ needsAndroid: true, webOnly: false });
    }
  });

  it('skips heavy Android work only for proven narrow web-only paths', () => {
    for (const paths of [
      ['public/brand.svg'],
      ['public/favicon.ico', 'public/pocket.svg'],
      ['index.html'],
      ['index.html', 'public/brand.svg'],
      ['src/App.tsx'],
      ['src/styles.css'],
      ['src/main.tsx'],
      ['src/public-fx.ts'],
      ['tests/landing-page.test.ts'],
      ['tests/public-currency-explorer.test.ts'],
      ['public/_headers'],
      ['public/theme-boot.js'],
    ]) {
      expect(classifyChangedPaths(paths), paths.join(', ')).toMatchObject({
        needsAndroid: false,
        webOnly: true,
        reason: 'web-only-change',
      });
    }
  });

  it('allows the public page combo but forces full validation with shared activity-copy', () => {
    const combo = [
      'src/App.tsx',
      'src/styles.css',
      'src/main.tsx',
      'src/public-fx.ts',
      'tests/landing-page.test.ts',
      'tests/public-currency-explorer.test.ts',
      'index.html',
      'public/brand.svg',
    ];
    expect(classifyChangedPaths(combo)).toMatchObject({ needsAndroid: false, webOnly: true, reason: 'web-only-change' });
    expect(classifyChangedPaths([...combo, 'shared/activity-copy.ts'])).toMatchObject({
      needsAndroid: true,
      webOnly: false,
      reason: 'app-change',
    });
  });

  it('fails closed on whitespace-padded or backslashed filenames', () => {
    for (const path of [' src/App.tsx', 'src/App.tsx ', 'src\\App.tsx', 'public\\brand.svg', ' public/brand.svg']) {
      expect(classifyChangedPaths([path]), JSON.stringify(path)).toMatchObject({ needsAndroid: true, webOnly: false });
    }
    expect(parseChangedPathsFromDiffZ('src\\App.tsx\0public/brand.svg\0')).toEqual(['src\\App.tsx', 'public/brand.svg']);
  });

  it('keeps mixed and unknown changes fully validated', () => {
    expect(classifyChangedPaths(['public/brand.svg', 'shared/activity-copy.ts'])).toMatchObject({
      needsAndroid: true,
      reason: 'app-change',
    });
    expect(classifyChangedPaths(['public/brand.svg', 'vendor/new-file.bin'])).toMatchObject({
      needsAndroid: true,
      reason: 'app-change',
    });
    expect(classifyChangedPaths([])).toMatchObject({ needsAndroid: true, reason: 'no-changed-paths' });
    expect(classifyChangedPaths(['../outside.ts'])).toMatchObject({ needsAndroid: true, reason: 'unknown-change' });
    expect(classifyChangedPaths(['/absolute/path.ts'])).toMatchObject({ needsAndroid: true });
  });

  it('handles Unicode paths without truncation or misclassification', () => {
    expect(classifyChangedPaths(['public/café-文件.svg'])).toMatchObject({ needsAndroid: false, webOnly: true });
    expect(classifyChangedPaths(['public/emoji-🎉.svg'])).toMatchObject({ needsAndroid: false, webOnly: true });
    expect(classifyChangedPaths(['src/café.ts'])).toMatchObject({ needsAndroid: true, webOnly: false });
    expect(classifyChangedPaths(['shared/café.ts'])).toMatchObject({ needsAndroid: true, webOnly: false });
    expect(parseChangedPathsFromDiffZ('public/café-文件.svg\0src/café.ts\0')).toEqual(['public/café-文件.svg', 'src/café.ts']);
  });

  it('classifies renames in either direction via delete plus add under --no-renames', () => {
    // git diff --no-renames --name-only -z emits old path (delete) and new
    // path (add) as separate NUL-separated entries. Both are classified.
    expect(parseChangedPathsFromDiffZ('src/old-name.tsx\0mobile/src/new-name.tsx\0')).toEqual([
      'src/old-name.tsx',
      'mobile/src/new-name.tsx',
    ]);
    expect(classifyChangedPaths(['src/old-name.tsx', 'mobile/src/new-name.tsx'])).toMatchObject({
      needsAndroid: true,
      reason: 'app-change',
    });
    expect(classifyChangedPaths(['mobile/src/old-name.tsx', 'public/new-name.svg'])).toMatchObject({
      needsAndroid: true,
    });
    expect(classifyChangedPaths(['public/old.svg', 'public/new.svg'])).toMatchObject({
      needsAndroid: false,
      webOnly: true,
    });
  });

  it('classifies deletes according to the deleted path', () => {
    expect(classifyChangedPaths(['mobile/src/screens/Removed.tsx'])).toMatchObject({ needsAndroid: true });
    expect(classifyChangedPaths(['public/removed.svg'])).toMatchObject({ needsAndroid: false, webOnly: true });
    expect(classifyChangedPaths(['shared/activity-copy.ts'])).toMatchObject({ needsAndroid: true });
  });

  it('does not truncate a large diff; a late mobile path still forces full validation', () => {
    const paths = Array.from({ length: 5000 }, (_, i) => `public/file-${i}.svg`);
    paths.push('mobile/src/screens/LateMobile.tsx');
    expect(classifyChangedPaths(paths)).toMatchObject({ needsAndroid: true, reason: 'app-change' });
    const webOnlyLarge = Array.from({ length: 5000 }, (_, i) => `public/file-${i}.svg`);
    expect(classifyChangedPaths(webOnlyLarge)).toMatchObject({ needsAndroid: false, webOnly: true });
  });

  it('parses --name-only -z output including Unicode and spaced names', () => {
    const output = 'public/a file.svg\0src/b.ts\0public/café.svg\0';
    expect(parseChangedPathsFromDiffZ(output)).toEqual(['public/a file.svg', 'src/b.ts', 'public/café.svg']);
  });
});

describe('classifier CLI safety', () => {
  it('ignores CHANGED_PATHS env override and fails closed without diff SHAs', () => {
    const script = resolve(process.cwd(), 'scripts/classify-pr-changes.mjs');
    const env: NodeJS.ProcessEnv = { ...process.env, EVENT_NAME: 'pull_request', CHANGED_PATHS: '["public/brand.svg"]', GITHUB_OUTPUT: '' };
    delete env.BASE_SHA;
    delete env.HEAD_SHA;
    const result = spawnSync(process.execPath, [script], { cwd: process.cwd(), encoding: 'utf8', env });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('needs_android=true');
    expect(result.stdout).toContain('reason=missing-diff-shas');
    expect(result.stdout).not.toContain('needs_android=false');
  });

  it('defaults to full validation when EVENT_NAME is missing', () => {
    const script = resolve(process.cwd(), 'scripts/classify-pr-changes.mjs');
    const env: NodeJS.ProcessEnv = { ...process.env, GITHUB_OUTPUT: '' };
    delete env.EVENT_NAME;
    delete env.CHANGED_PATHS;
    const result = spawnSync(process.execPath, [script], { cwd: process.cwd(), encoding: 'utf8', env });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('needs_android=true');
    expect(result.stdout).toContain('reason=not-a-pull-request');
  });
});

describe('path-aware workflow wiring', () => {
  it('gates heavy Android jobs behind the classifier on pull requests without suppressing non-PR runs', () => {
    const androidCi = readWorkflow('android-ci.yml');

    expect(androidCi).toContain('classify-pr-changes:');
    expect(androidCi).toContain('node scripts/classify-pr-changes.mjs');
    expect(androidCi).toContain("needs.classify-pr-changes.outputs.needs_android == 'false'");
    expect(androidCi).toContain('!cancelled()');
    for (const job of ['android-debug:', 'android-release-build:', 'android-instrumentation:', 'ios-core:']) {
      expect(androidCi, job).toContain(job);
    }
    expect(androidCi).toContain('android-build:');
    // Skip only when classification succeeded with explicit false. Missing
    // output, skipped classifier, or failure must keep full validation.
    expect(androidCi).toContain("needs.classify-pr-changes.result == 'success'");
  });

  it('runs android-instrumentation on classifier failure, not only skipped/success', () => {
    const androidCi = readWorkflow('android-ci.yml');
    const instrumentation = androidCi.split('\n  android-instrumentation:')[1]?.split('\n  android-build-gated:')[0] ?? '';
    const jobIf = instrumentation.split('\n    needs:')[0];

    expect(jobIf).toContain('!cancelled()');
    expect(jobIf).toContain("github.event_name != 'push'");
    expect(jobIf).not.toContain("needs.classify-pr-changes.result == 'skipped'");
    expect(jobIf).not.toContain("needs.classify-pr-changes.result == 'failure'");
    // Skip only on explicit proven web-only: success result plus false output
    // inside a pull_request, negated so failure/skipped/missing all run.
    expect(jobIf).toContain("!(github.event_name == 'pull_request' && needs.classify-pr-changes.result == 'success' && needs.classify-pr-changes.outputs.needs_android == 'false')");
  });

  it('keeps ios-core running on main pushes and all non-web-only events', () => {
    const androidCi = readWorkflow('android-ci.yml');
    const iosCore = androidCi.split('\n  ios-core:')[1]?.split('\n  android-instrumentation:')[0] ?? '';

    // Baseline ios-core has no push exclusion; it must run on push to main.
    expect(iosCore).not.toContain("github.event_name != 'push'");
    // Run unless classification succeeded with explicit false. This covers
    // push (classifier skipped), failure, missing output, and true.
    expect(iosCore).toContain("needs.classify-pr-changes.result != 'success'");
    expect(iosCore).toContain("needs.classify-pr-changes.outputs.needs_android != 'false'");
    expect(iosCore).toContain('!cancelled()');
  });

  it('leaves CodeQL byte-identical to origin/main with both languages always running', () => {
    const codeql = readWorkflow('codeql.yml');

    // Mandatory code scanning must never be filtered: no classifier, no
    // conditional matrix, no skipped analysis on any event.
    expect(codeql).not.toContain('classify-pr-changes');
    expect(codeql).not.toContain('fromJSON(');
    expect(codeql).toContain('language: javascript-typescript');
    expect(codeql).toContain('language: java-kotlin');
    expect(codeql).toContain('build-mode: manual');
    expect(codeql).toContain("cron: '30 6 * * 1'");
    expect(codeql).toContain('- name: Initialize CodeQL');
    expect(codeql).toContain('- name: Analyze code');
  });

  it('leaves push, manual dispatch, schedules, and the release detector untouched', () => {
    const androidCi = readWorkflow('android-ci.yml');
    const codeql = readWorkflow('codeql.yml');
    const release = readWorkflow('android-release.yml');
    const detector = readFileSync(resolve(process.cwd(), 'scripts/detect-android-release-change.mjs'), 'utf8');

    expect(androidCi).toContain('workflow_dispatch:');
    expect(androidCi).toMatch(/push:\s*\n\s+branches: \[main\]/);
    expect(codeql).toContain("cron: '30 6 * * 1'");
    expect(codeql).not.toContain('workflow_dispatch');
    expect(release).not.toContain('classify-pr-changes');
    expect(detector).not.toContain('classify-pr-changes');
    expect(release).toContain('node scripts/detect-android-release-change.mjs');
  });

  it('keeps CI verify unconditional', () => {
    const ci = readWorkflow('ci.yml');

    expect(ci).toContain('  verify:');
    expect(ci).not.toContain('classify-pr-changes');
    expect(ci).not.toContain('if: github.event_name');
  });

  it('preserves release and deploy triggers byte-for-byte', () => {
    const release = readWorkflow('android-release.yml');
    const deploy = readWorkflow('deploy.yml');

    expect(release).toMatch(/^on:\r?\n  push:\r?\n    branches: \[main\]/m);
    expect(release).toContain('workflow_dispatch:');
    expect(release).toContain('group: android-release-${{ github.ref }}');
    expect(deploy).toContain('workflow_dispatch:');
    expect(deploy).toMatch(/push:\s*\n\s+branches: \[main\]/);
  });
});
