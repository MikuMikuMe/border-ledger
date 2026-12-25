import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';

const css=(name:string)=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

// jsdom does no layout, so these hold the rules that were checked in a browser.
it.each([
  ['components/ask-ledger.css',/\.ask-reason \{ display:grid; justify-items:start;/],
  ['styles.css',/\.account-select select, \.budget-page select \{ appearance: none;.*var\(--select-chevron\)/],
  ['styles.css',/\.landing-snapshot \.activity-record-count,\s*\.landing-snapshot \.activity-record-completeness \{ display: none; \}/],
  ['components/statement-import.css',/\.account-select select \{[^}]*background-color:/],
  ['components/pulse-preferences.css',/\.preference-puzzles \{ padding-block: var\(--space-section\)/],
  ['accounts.css',/:is\(\.pulse-preferences,\.language-setting,\.settings-layout\) \{max-width:54rem\}/],
  ['accounts.css',/\.lunchflow-connection-controls:last-child \{[^}]*border-block-end:0/],
  ['accounts.css',/\.privacy-panel \.text-button \{min-height:var\(--shape-target\)\}/],
  ['components/manual-entry.css',/:has\(\.is-draft\) \{[^}]*border: 1px solid var\(--rule\)/],
  ['components/manual-entry.css',/:where\(:not\(\.draft-day, \.draft-money, \.purchase-description, \.category-picker\)\)/],
  ['components/category-icon.css',/\.category-chooser input \{[^}]*border: 1px solid var\(--deep-rule\)/],
])('%s keeps its polish rule',(name,rule)=>expect(css(name)).toMatch(rule));

it('keeps message boxes on theme colours, readable in dark mode',()=>{
  const styles=css('styles.css');
  expect(styles).toMatch(/\.connection-notice\.is-error \{[^}]*background: var\(--danger-soft\)/);
  expect(styles).toMatch(/\.plaid-selection-dialog \{[^}]*background: var\(--action-soft\); color: var\(--ink\)/);
  expect(styles).toMatch(/\.plaid-account-option\.is-selected \{[^}]*background: var\(--action-soft\)/);
  expect(styles).toMatch(/\.recurring-state-panel\.is-warning \{[^}]*background: var\(--review-soft\)/);
  expect(styles).toMatch(/\.recurring-state-panel\.is-error \{[^}]*background: var\(--danger-soft\)/);
  expect(styles).toMatch(/\.recurring-warning-line \{[^}]*background: var\(--review-soft\); font: \.875rem/);
});

it('keeps no fixed light box colours in styles.css',()=>{
  const styles=css('styles.css');
  for(const fixed of ['#fbefef','#f3f0e8','#fbf5e8','#fffdf4','#f2f8f3','#e6d7b7','#efcdcd'])expect(styles).not.toContain(fixed);
});
