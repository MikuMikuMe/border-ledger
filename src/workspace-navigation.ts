import {useLayoutEffect, useRef, useState} from 'react';
import {freshHome, type EvidenceScope, type HomeState} from '../shared/pulse-navigation';
import type {Transaction} from './domain/types';
import {ledgerSession} from './domain/api';

const destinations = ['overview','analysis','budget','recurring','wealth','transactions','imports','accounts'] as const;
export type View = typeof destinations[number];
export type ActivityFilters = {
  query: string; currency: string; category: string;
  status: Transaction['status'] | 'all'; source: Transaction['source'] | 'all';
  expanded: boolean;
};
type Entry = {
  key: string; view: View; home: HomeState; evidence?: EvidenceScope;
  filters?: ActivityFilters; scroll: number; focus?: string;
};

function directView(): View {
  const params = new URLSearchParams(location.search);
  if (['ledgerId','ledger','userId'].some(name=>params.has(name))) return 'overview';
  if (params.has('lunchflow')) return 'accounts';
  return destinations.find(view => view === params.get('view')) ?? 'overview';
}

function canOpen(evidence?: EvidenceScope) {
  const identity = ledgerSession.snapshot().identity;
  if (!identity) return false;
  const scope = evidence?.selection;
  if (!scope) return true;
  return scope.ownerId === identity.userId && scope.ledgerId === identity.ledgerId;
}

function createEntry(view: View, home = freshHome(), evidence?: EvidenceScope): Entry {
  return {key: crypto.randomUUID(), view, home, evidence, scroll: 0};
}

function recordEntry({key, view}: Entry, replace: boolean) {
  const url = view === 'overview' ? '/app' : '/app?view=' + view;
  if (replace) history.replaceState({key, view}, '', url);
  else history.pushState({key, view}, '', url);
}

function capture(entry: Entry) {
  entry.scroll = window.scrollY;
  const focused = document.activeElement;
  const anchor = focused?.closest<HTMLElement>('[data-focus]');
  entry.focus = anchor?.dataset.focus;
  if (entry.view === 'overview') entry.home = {...entry.home, scroll: entry.scroll, focus: entry.focus};
}

function restore(entry: Entry) {
  const main = document.getElementById('workspace');
  const target = entry.focus && [...document.querySelectorAll<HTMLElement>('button[data-focus], input[data-focus]')]
    .find(node => node.dataset.focus === entry.focus && node.getClientRects().length);
  (target || main)?.focus({preventScroll:true});
  if (entry.scroll !== window.scrollY) window.scrollTo(0, entry.scroll);
}

function shouldSkipNavigation(entry: Entry, view: View, evidence?: EvidenceScope) {
  return entry.view === view && !entry.evidence && !evidence;
}

function nextNavigationEntry(entry: Entry, view: View, evidence?: EvidenceScope) {
  const next = createEntry(view, entry.home, evidence && {...evidence, returnKey:entry.key});
  if (view === 'transactions' && view === entry.view) next.filters = entry.filters;
  return next;
}

function patchHomeEntry(active: Entry, key: string, change: Partial<HomeState>) {
  return active.key === key ? {...active, home:{...active.home, ...change}} : active;
}

function restorePopEntry(event: PopStateEvent, entries: Map<string, Entry>, current: Entry, setEntry: (next: Entry) => void) {
  const saved = entries.get(event.state?.key);
  if (saved === current) return;
  capture(current);
  const next = saved ?? createEntry(directView());
  if (!saved) recordEntry(next, true);
  setEntry(next);
}

// Only opaque keys reach browser storage. All financial state dies with the session provider.
function useWorkspaceHistory() {
  const [entry, setEntry] = useState(() => createEntry(directView()));
  const entries = useRef(new Map<string, Entry>());
  const current = useRef(entry);
  const hosted = location.pathname === '/app';
  useLayoutEffect(() => {
    const initial = current.current;
    if (!hosted) return;
    const policy = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    recordEntry(initial, true);
    entries.current.set(initial.key, initial);
    const pop = (event: PopStateEvent) => restorePopEntry(event, entries.current, current.current, setEntry);
    window.addEventListener('popstate', pop);
    return () => {
      window.removeEventListener('popstate', pop);
      history.scrollRestoration = policy;
      entries.current.clear();
    };
  }, [hosted, setEntry]);
  useLayoutEffect(() => {
    const changed = current.current.key !== entry.key;
    current.current = entry;
    if (!hosted) return;
    entries.current.set(entry.key, entry);
    if (changed) restore(entry);
  }, [entry, hosted]);
  function push(next: Entry) {
    if (hosted) recordEntry(next, false);
    setEntry(next);
  }
  function closePayment() {
    if (hosted && entry.evidence?.returnKey) history.back();
    else setEntry(active => ({...active, evidence:undefined}));
  }
  return {entry, setEntry, current, push, closePayment};
}

export function useWorkspaceNavigation() {
  const {entry, setEntry, current, push, closePayment} = useWorkspaceHistory();

  function navigate(view: View, evidence?: EvidenceScope) {
    if (current.current !== entry || !canOpen(evidence)) return;
    if (shouldSkipNavigation(entry, view, evidence)) return;
    capture(entry);
    push(nextNavigationEntry(entry, view, evidence));
  }
  function updateHome(change: Partial<HomeState>) {
    setEntry(active => patchHomeEntry(active, entry.key, change));
  }
  return {entry, navigate, updateHome, closePayment};
}
