import {isDeepStrictEqual} from 'node:util';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';

export function usableRow(sample, expected) {
  const {route, query, revision, focused, selectable, rows} = sample;
  const actual = [route, query, revision, focused, selectable, rows];
  const wanted = ['Transactions', expected.query, expected.revision, true, true, expected.rows];
  if (!isDeepStrictEqual(actual, wanted)) return null;
  const label = rows[0] ?? null;
  return label === expected.previous ? null : label;
}

function options(categories, query, parent = null, prefix = '') {
  return categories.filter(row => row.parent === parent && !row.archived).flatMap(({name}) => {
    const label = prefix + name;
    const current = label.toLowerCase().includes(query) ? [label] : [];
    return current.concat(options(categories, query, name, label + ' / '));
  });
}

function arm({query, revision}) {
  const [down, up] = query ? ['keydown', 'keyup'] : ['pointerdown', 'pointerup'];
  const mark = window.pulse = {revision: window.pulse?.revision ?? revision - 1};
  document.addEventListener(down, event => {
    if (!event.isTrusted) return;
    mark.at = performance.now();
    mark.revision++;
    function feedback() {
      const field = document.querySelector('.draft-category [role=combobox]');
      const form = document.querySelector('.manual-form input');
      if (query ? field.value === query : form?.getClientRects().length) {
        mark.feedback = performance.now();
      } else if (mark === window.pulse) requestAnimationFrame(feedback);
    }
    requestAnimationFrame(feedback);
  }, {once: true, capture: true});
  document.addEventListener(up, event => {
    if (event.isTrusted) mark.release = performance.now();
  }, {once: true, capture: true});
}

function observe() {
  const input = document.querySelector('.draft-category [role=combobox]');
  const list = document.getElementById(input.getAttribute('aria-controls'));
  const rows = Array.from(list.querySelectorAll('.category-matches [role=option]'));
  const first = rows[0];
  function visible(element) {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }
  return {
    ...window.pulse, usable: performance.now(), query: input.value,
    focused: document.activeElement === input && !input.matches(':disabled') && visible(input),
    route: document.querySelector('nav [aria-current="page"]')?.textContent,
    selectable: input.getAttribute('aria-expanded') === 'true' && first?.matches('[aria-selected=true]:enabled')
      && input.getAttribute('aria-activedescendant') === first.id && visible(first),
    // The preceding aria-hidden category tile may contain a decorative initial.
    rows: rows.map(option => option.lastChild.nodeValue),
  };
}

async function interact(page, query) {
  if (query) return page.keyboard.press(query.at(-1));
  await page.click('.transaction-entry .section-heading > button:has-text("Add transaction")');
  await page.click('.draft-category [role=combobox]:enabled');
}

function recordInput(trace, sample, expected) {
  const {query, revision, previous, rows} = expected;
  const id = 'web-' + revision;
  const base = {id, revision, route: 'transactions'};
  trace.events.push({...base, kind: 'input', at: sample.at, release: sample.release, previous,
    action: query ? 'query' : 'picker', previousRevision: revision - 1, expected: rows[0]});
  trace.events.push({...base, kind: 'feedback', at: sample.feedback});
  return {base, id, frameId: id + '-raf'};
}

async function measure(page, trace, expected) {
  const {query, revision} = expected;
  await page.evaluate(arm, {query, revision});
  await interact(page, query);
  await page.waitForFunction(() => window.pulse.feedback && window.pulse.release);
  const sample = await page.evaluate(observe);
  const content = usableRow(sample, expected);
  const {base, id, frameId} = recordInput(trace, sample, expected);
  if (!content) throw Error('Incorrect web picker result');
  const frame = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now()))));
  if (usableRow(await page.evaluate(observe), expected) !== content) throw Error('Web picker changed before frame');
  trace.events.push({...base, kind: 'usable', at: sample.usable, frameId, content,
    focused: sample.focused, selectable: sample.selectable});
  trace.frames.push({id, frameId, at: frame, source: 'raf'});
  return content;
}

async function openTransactions(page, narrow) {
  if (narrow) {
    await page.setViewportSize({width: 320, height: 640});
    await page.click('.mobile-menu');
  }
  await page.click('nav .nav-item:has-text("Transactions")');
}

async function selectRent(page, output) {
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => {
    const input = document.querySelector('.draft-category [role=combobox]');
    return input.value === 'Rent' && input.getAttribute('aria-expanded') === 'false' && input.validity.valid;
  });
  await page.screenshot({path: join(output, 'web-selected.png')});
}

export async function captureWeb(context) {
  const {fixture, output} = context;
  const trace = {host: 'web', events: [], frames: [],
    revisionSource: 'Trusted input sequence starting at fixture revision, not a server revision',
    method: 'Focused category combobox with active, selectable match. Animation frame proxy only, no physical presentation or IME claim.'};
  try {
    await withWebApp(context, async page => {
      await openTransactions(page, context.narrow);
      let previous = '';
      let revision = fixture.revision;
      for (const query of ['', 'r', 're', 'ren']) {
        const rows = options(fixture.categories, query);
        previous = await measure(page, trace, {query, rows, revision: ++revision, previous});
        await page.screenshot({path: join(output, 'web-' + revision + '.png')});
      }
      await selectRent(page, output);
    });
    trace.selected = 'Rent';
    return trace;
  } finally {
    writeFileSync(join(output, 'web.json'), JSON.stringify(trace, null, 2));
  }
}
