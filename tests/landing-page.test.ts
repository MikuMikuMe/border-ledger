// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../src/App';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

describe('public landing page', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    container?.remove();
    container = null;
  });

  function renderLandingPage() {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root!.render(createElement(App, { initialRoute: 'landing' }));
    });
    return container;
  }

  function clickButton(label: string) {
    const el = container!; const button = Array.from(el.querySelectorAll('button')).find((item) => item.textContent?.trim() === label);
    expect(button).toBeDefined();
    act(() => { button!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  }

  function buttonContaining(label: string) {
    return Array.from(container!.querySelectorAll('button')).find((item) => item.textContent?.includes(label));
  }

  function clickButtonContaining(label: string) {
    act(() => { buttonContaining(label)!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  }

  it('introduces the product and offers a protected workspace handoff', () => {
    renderLandingPage();

    expect(container?.querySelector('main.landing-page')).not.toBeNull();
    expect(container?.textContent).toContain('Your spending, across currencies.');
    expect(container?.textContent).toContain('Sample spending');
    expect(container?.textContent?.toLowerCase()).not.toContain('demo');
    expect(container?.querySelector('a.landing-primary-action[href="/app"]')?.textContent).toContain('Enter private ledger');
  });

  it('updates the sample reporting window and provisional state', () => {
    renderLandingPage();

    clickButton('Today');
    expect(container?.querySelector('[aria-label="Snapshot reporting window"] [aria-pressed=true]')?.textContent?.trim()).toBe('Today');

    clickButton('Include provisional alerts');
    expect(container?.textContent).toContain('Provisional included');
  });

  it('shows the month sample by default in a compact three-row preview', () => {
    renderLandingPage();
    expect(container?.querySelector('[aria-label="Snapshot reporting window"] [aria-pressed=true]')?.textContent?.trim()).toBe('This month');
    expect(container?.querySelectorAll('.activity-record')).toHaveLength(3);
    expect(container?.textContent).toContain('Showing 3 of 12');
  });

  it('shows compact side-by-side currency totals and both private links', () => {
    renderLandingPage();
    const cells = container?.querySelectorAll('.landing-currency-cell');
    expect(cells?.[0]?.textContent).toContain('96.29');
    expect(cells?.[1]?.textContent).toContain('61.60');
    expect(container?.querySelectorAll('a[href="/app"]')).toHaveLength(2);
  });

  it('counts only needs_review in the review label', () => {
    renderLandingPage();
    expect(container?.textContent).toContain('1 transaction needs review');
  });

  it('expands on demand to all records and collapses back', () => {
    const el = renderLandingPage();
    const summary = el.querySelector('.landing-activity-summary');
    expect(summary).not.toBeNull();
    expect(summary!.getAttribute('role')).toBe('status');
    expect(summary!.textContent).toContain('Showing 3 of 12');
    clickButtonContaining('Load more');
    expect(el.querySelectorAll('.activity-record')).toHaveLength(12);
    expect(summary!.textContent).toContain('Showing 12 of 12');
    clickButtonContaining('Show fewer');
    expect(el.querySelectorAll('.activity-record')).toHaveLength(3);
    expect(summary!.getAttribute('role')).toBe('status');
    expect(summary!.textContent).toContain('Showing 3 of 12');
  });

  it('shows eight week rows when expanded and resets to three on month', () => {
    renderLandingPage();
    clickButton('This week');
    clickButtonContaining('Load more');
    expect(container?.querySelectorAll('.activity-record')).toHaveLength(8);
    clickButton('This month');
    expect(container?.querySelectorAll('.activity-record')).toHaveLength(3);
    expect(container?.textContent).toContain('Showing 3 of 12');
  });

  it('includes provisional totals for week 135.90 and month 190.50', () => {
    renderLandingPage();
    clickButton('This week');
    clickButton('Include provisional alerts');
    expect(container?.textContent).toContain('135.90');
    expect(container?.querySelectorAll('.activity-record')).toHaveLength(3);
    clickButton('This month');
    expect(container?.textContent).toContain('190.50');
  });

  it('opens read-only facts for a sample entry and closes cleanly', () => {
    renderLandingPage();
    clickButtonContaining('Union Station Market');
    const dialog = container?.querySelector('dialog');
    expect(dialog?.textContent).toContain('Union Station Market');
    expect(dialog?.textContent).toContain('Accounting date');
    expect(dialog?.textContent).toContain('Public sample — not your ledger.');
    expect(dialog?.querySelector('textarea,input,select')).toBeNull();
    clickButton('Close');
    expect(container?.querySelector('dialog')).toBeNull();
  });

  it('shows a single record for Today without an expand control', () => {
    renderLandingPage();
    clickButton('Today');
    expect(container?.querySelectorAll('.activity-record')).toHaveLength(1);
    expect(container?.querySelector('.activity-record')?.textContent).toContain('Union Station Market');
    expect(buttonContaining('Load more')).toBeUndefined();
  });

  it('uses the mark decoratively on the public landing brand', () => {
    renderLandingPage();
    const brand = container?.querySelector('a.landing-brand');
    expect(brand?.getAttribute('href')).toBe('/');
    expect(brand?.querySelector('svg.brand-mark[aria-hidden="true"]')).not.toBeNull();
    expect(brand?.textContent).toContain('Border Ledger');
  });
  it('dates each sample window', () => {
    renderLandingPage();
    const basis = () => container!.querySelector('.landing-snapshot-basis')!.textContent;
    expect(basis()).toContain('Oct 1, 2026 – Oct 12, 2026');
    clickButton('Today');
    expect(basis()).toContain('Oct 12, 2026');
    expect(basis()).not.toContain('–');
  });
});

