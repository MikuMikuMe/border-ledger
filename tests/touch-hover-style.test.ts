import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

const css = (name: string) => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');

// Returns the content of every `@media (hover: hover)` block.
function hoverBlocks(text: string): string[] {
  const blocks: string[] = [];
  const re = /@media\s*\(\s*hover\s*:\s*hover\s*\)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < text.length && depth > 0) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      i++;
    }
    blocks.push(text.slice(start, i - 1));
  }
  return blocks;
}

const FILES = [
  'styles.css', 'shell.css', 'pulse-home.css', 'wealth.css', 'overview-conversion.css',
  'accounts.css', 'main-change.css',
  'components/pulse-controls.css', 'components/pulse-preferences.css', 'components/review-alerts.css',
  'components/receipt-scan.css', 'components/category-icon.css', 'components/category-organizer.css',
  'components/manual-entry.css', 'components/date-picker.css', 'components/transaction-records.css',
  'components/statement-import.css', 'components/recurring.css', 'components/ask-ledger.css',
  'components/housekeeping.css', 'components/public-shop.css', 'components/budget-progress.css',
  'i18n/language-picker.css', 'login-demo/login-demo.css',
];

function stripHoverBlocks(text: string): string {
  let out = '';
  let last = 0;
  const re = /@media\s*\(\s*hover\s*:\s*hover\s*\)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out += text.slice(last, m.index);
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < text.length && depth > 0) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      i++;
    }
    last = i;
    re.lastIndex = i;
  }
  out += text.slice(last);
  return out;
}

it('keeps every :hover rule inside @media (hover: hover)', () => {
  const offenders: string[] = [];
  for (const file of FILES) {
    const outside = stripHoverBlocks(css(file));
    for (const line of outside.split('\n')) {
      if (line.includes(':hover')) offenders.push(`${file}: ${line.trim().slice(0, 120)}`);
    }
  }
  expect(offenders).toEqual([]);
});

it('reserves :focus for the skip link and the two outlines that must stay off', () => {
  const allowed: Array<[string, string]> = [
    ['shell.css', '.shell-skip:focus'],
    ['shell.css', '.page-content:focus'],
    ['components/housekeeping.css', '.housekeeping:focus'],
    ['components/ask-ledger.css', '.ask-discovery:focus'],
  ];
  const offenders: string[] = [];
  for (const file of FILES) {
    const re = /:focus(?![\w-])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(css(file)))) {
      const at = css(file).slice(Math.max(0, m.index - 60), m.index + 20);
      if (!allowed.some(([f, s]) => f === file && at.includes(s))) offenders.push(`${file}: ...${at.trim().slice(-80)}`);
    }
  }
  expect(offenders).toEqual([]);
});

it('keeps keyboard focus visible', () => {
  expect(css('styles.css')).toMatch(/:focus-visible \{ outline: var\(--focus-width\) solid var\(--action\)/);
  expect(css('shell.css')).toMatch(/\.shell-skip:focus-visible/);
  expect(css('pulse-home.css')).toMatch(/:focus-visible \{ outline:2px solid var\(--accent\)/);
});

it('suppresses the ring for code-set focus after a tap, keeps it for keyboard', () => {
  const nav = readFileSync(new URL('../src/workspace-navigation.ts', import.meta.url), 'utf8');
  expect(nav).toContain('installFocusModality');
  expect(nav).toContain("dataset.touchFocus = 'hidden'");
  expect(nav).toContain('focusElement');
  expect(nav).toContain("window.addEventListener('keydown'");
  expect(nav).toContain("window.addEventListener('pointerdown'");
  const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  expect(main).toContain('installFocusModality()');
  const sheet = readFileSync(new URL('../src/components/PulseControls.tsx', import.meta.url), 'utf8');
  expect(sheet).toContain('focusElement(opener)');
  const manual = readFileSync(new URL('../src/components/ManualTransactions.tsx', import.meta.url), 'utf8');
  expect(manual).toContain('focusElement(opener)');
  expect(manual).toContain('focusElement(trigger.current)');
  expect(manual).toContain('focusElement(addButton.current)');
  const styles = css('styles.css');
  expect(styles).toMatch(/:root\[data-touch-focus='hidden'\] :focus-visible \{ outline: none !important/);
});

it('keeps no JS-set touch focus ring from :focus-within outlines', () => {
  // On a touch device the browser never matches :focus-visible for a tap, so a
  // ring after a tap must come from a plain :focus rule or a hover rule. Both
  // are banned above. This guards the companion rule: focus rings that are
  // keyed to :focus-within (which fires for tap-focus too) must stay visible
  // only for keyboard users, or stay absent on touch devices.
  const focusWithin = [
    'components/date-picker.css', // .date-field:focus-within > label > input { border-color }
    'components/ask-ledger.css', // .ask-composer:focus-within { border-color }
    'components/category-organizer.css', // :focus-within row background
    'components/manual-entry.css', // :has(:focus-visible) wrappers
    'components/housekeeping.css', // label:has(:focus-visible)
    'components/transaction-records.css', // .activity-record:focus-within background
    'styles.css', // code-set focus after a tap is suppressed via :root[data-touch-focus]
  ];
  // wrappers keyed to :focus-visible are already touch-safe (the browser does
  // not match :focus-visible for a tap); only plain :focus-within rings drawn
  // on the wrapper itself are banned. The .dropzone file pickers keep theirs:
  // the input inside is opacity:0 and only reachable by keyboard, so a tap on
  // the zone opens the picker instead of focusing it.
  const banned = [
    'components/date-picker.css',
    'components/ask-ledger.css',
    'components/category-organizer.css',
    'components/manual-entry.css',
    'components/housekeeping.css',
    'components/transaction-records.css',
  ];
  const wrapperExempt = [
    // the real <select> is stretched over the wrapper with opacity:0; keyboard
    // focus lands on it, a tap opens the native picker. The wrapper ring is
    // the only visible focus indicator for keyboard users.
    '.category-spending .category-choice:focus-within',
    // same pattern: the hidden file input inside .dropzone is keyboard-only;
    // a tap on the zone opens the picker and never leaves it focused.
    '.review-desk .dropzone:focus-within',
    '.dropzone:focus-within',
  ];
  for (const file of banned) {
    const text = css(file);
    const bad: string[] = [];
    text.split('\n').forEach((line, i) => {
      if (!line.includes(':focus-within')) return;
      if (!/outline\s*:\s*(?!none)/.test(line)) return;
      if (wrapperExempt.some(s => line.includes(s))) return;
      bad.push(`${file}:${i + 1}: ${line.trim().slice(0, 110)}`);
    });
    expect(bad, file).toEqual([]);
  }
});
