import baseline from '../scripts/qa/localization-inventory.json';
import native from '../shared/i18n/native';
import { expect, it } from 'vitest';
import { checkWorkspace, collect, regressions } from '../scripts/qa/localization-copy.mjs';

it('rejects newly hardcoded copy in production presentation sources', () => {
  expect(checkWorkspace()).toEqual([]);
});

it('detects conditional JSX, accessibility labels, validation errors and native notifications', () => {
  const surfaces = {
    'src/View.tsx': '<button aria-label="Dismiss">{open ? "Open" : "Closed"}</button>',
    'mobile/src/View.tsx': '<Text accessibilityHint="Edit amount">New balance</Text>',
    'worker/route.ts': "return json({ error: 'Cannot save the account.' });",
    'android/app/src/main/Notice.kt': 'builder.setContentTitle("Review transactions")',
  };
  const found = Object.fromEntries(Object.entries(surfaces).map(([file, source]) => [file, collect(file, source)]));
  expect(regressions(found, {})).toHaveLength(7);
  expect(found['src/View.tsx']).toEqual({ Dismiss: 1, Open: 1, Closed: 1 });
  expect(regressions({ 'src/View.tsx': { Dismiss: 2 } }, found)).toHaveLength(1);
  expect(regressions({}, found)).toEqual([]);
});

it('detects untranslated screen-reader announcements without treating source data as copy', () => {
  const file = 'mobile/src/Progress.tsx';
  expect(collect(file, 'AccessibilityInfo.announceForAccessibility(`Downloaded ${count} items`)')).toEqual({ 'Downloaded {…} items': 1 });
  expect(collect(file, 'AccessibilityInfo.announceForAccessibility(t("Downloaded {count} items", { count }))')).toEqual({});
});

it('leaves source values, translated calls, machine fields and diagnostics untouched', () => {
  expect(collect('mobile/src/V.tsx', '<Text testID="name" accessibilityLabel={t("Account")}>{row.merchant}</Text>')).toEqual({});
  expect(collect('worker/service.ts', "console.error('database unavailable'); return {code:'db_offline'}")).toEqual({});
  expect(collect('android/app/src/main/Listener.kt', 'Log.i(TAG, "Upload failed")')).toEqual({});
});

it('covers the independently inventoried bridge failures and Worker messages', () => {
  const sites = Object.entries(baseline).filter(([file]) => file.startsWith('worker/') || file.includes('/react/') || file.endsWith('AndroidManifest.xml'));
  const owned = new Set(sites.flatMap(([, entries]) => Object.keys(entries)));
  owned.delete('Border Ledger'); // Proper name, also the Android application label.
  expect([...owned].filter(phrase => !Object.hasOwn(native, phrase))).toEqual([]);
});
