import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';

const css=(name:string)=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

// jsdom does no layout, so these hold the rules that were checked in a browser.
it.each([
  ['components/ask-ledger.css',/\.ask-reason \{ display:grid; justify-items:start;/],
  ['styles.css',/\.account-select select, \.budget-page select \{ appearance: none;.*var\(--select-chevron\)/],
  ['components/statement-import.css',/\.account-select select \{[^}]*background-color:/],
  ['components/pulse-preferences.css',/\.preference-puzzles \{ padding-block: var\(--space-section\)/],
  ['accounts.css',/:is\(\.pulse-preferences,\.language-setting,\.settings-layout\) \{max-width:54rem\}/],
  ['accounts.css',/\.lunchflow-connection-controls:last-child \{[^}]*border-block-end:0/],
  ['accounts.css',/\.privacy-panel \.text-button \{min-height:var\(--shape-target\)\}/],
  ['components/manual-entry.css',/:has\(\.is-draft\) \{[^}]*border: 1px solid var\(--rule\)/],
])('%s keeps its polish rule',(name,rule)=>expect(css(name)).toMatch(rule));
