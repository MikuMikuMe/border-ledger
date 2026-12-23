import {useLayoutEffect, useRef, useState} from 'react';
import {freshHome, type EvidenceScope, type HomeState} from '../shared/pulse-navigation';
import type {AskVisit} from '../shared/ask-periods';
import type {Transaction} from './domain/types';
import {ledgerSession} from './domain/api';

const destinations = ['overview','analysis','budget','recurring','wealth','transactions','imports','accounts'] as const;
export type View = typeof destinations[number];
export type ActivityFilters = {
  query: string; currency: string; category: string;
  status: Transaction['status'] | 'all'; source: Transaction['source'] | 'all';
  accountId?: string;
  dateRange?: {start: string; end: string};
  expanded: boolean;
};
export type PaymentChange = 'edit' | 'delete';
export type PaymentNotice = 'deletedDone' | 'restoredDone' | 'undoFailed';
export type DeletedPayment = {id: string; revision: number};
type Entry = {
  key: string; view: View; home: HomeState; evidence?: EvidenceScope; visit?: AskVisit;
  filters?: ActivityFilters; scroll: number; focus?: string; fromOverview?: boolean; refreshActivity?: boolean; notice?: PaymentNotice; deletedPayment?: DeletedPayment;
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

function focusTarget(focus?: string) {
  if (!focus) return;
  const controls = [...document.querySelectorAll<HTMLElement>('button[data-focus], input[data-focus]')];
  const target = controls.find(node => node.dataset.focus === focus && node.getClientRects().length);
  if (!target && focus.startsWith('payment:')) return controls.find(node => node.dataset.focus === 'search');
  return target;
}

export function restoreWorkspace(entry: Pick<Entry,'focus'|'scroll'>) {
  const main = document.getElementById('workspace');
  const target = focusTarget(entry.focus);
  (target || main)?.focus({preventScroll:true});
  if (entry.scroll !== window.scrollY) window.scrollTo(0, entry.scroll);
}

function shouldSkipNavigation(entry: Entry, view: View, evidence?: EvidenceScope) {
  return entry.view === view && !entry.evidence && !evidence;
}

function nextNavigationEntry(entry: Entry, view: View, evidence?: EvidenceScope) {
  const next = createEntry(view, entry.home, evidence && {...evidence, returnKey:entry.key});
  if (view === 'transactions') {
    next.fromOverview = entry.view === 'overview';
    if (entry.view === view) next.filters = entry.filters;
  }
  return next;
}

function patchHomeEntry(active: Entry, key: string, change: Partial<HomeState>) {
  return active.key === key ? {...active, home:{...active.home, ...change}} : active;
}

// An open form can ask before Back drops what was typed.
let mayLeave: () => boolean = () => true;
export function guardLeave(guard: () => boolean) {
  mayLeave = guard;
  return () => { if (mayLeave === guard) mayLeave = () => true; };
}

function restorePopEntry(event: PopStateEvent, entries: Map<string, Entry>, current: Entry, setEntry: (next: Entry) => void) {
  const saved = entries.get(event.state?.key);
  if (saved === current) return;
  if (!mayLeave()) {
    recordEntry(current, false);
    return;
  }
  capture(current);
  const next = saved ?? createEntry(directView());
  if (!saved) recordEntry(next, true);
  setEntry(next);
}

function noticeFor(change?: PaymentChange): PaymentNotice | undefined {
  return change === 'delete' ? 'deletedDone' : undefined;
}

function returnToList(current: Entry, entry: Entry, list: Entry | undefined, change?: PaymentChange, deleted?: DeletedPayment) {
  if (current !== entry) return;
  // The list is rebuilt on return, so it carries the confirmation.
  if (list) list.notice = noticeFor(change);
  if (list) list.deletedPayment = change === 'delete' ? deleted : undefined;
  if (change && list?.fromOverview) {
    list.refreshActivity = true;
    if (change === 'delete') list.focus = 'deleted';
  }
  history.back();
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
    if (changed) restoreWorkspace(entry);
  }, [entry, hosted]);
  function push(next: Entry) {
    if (hosted) recordEntry(next, false);
    setEntry(next);
  }
  function closePayment(change?: PaymentChange, deleted?: DeletedPayment) {
    if (hosted && entry.evidence?.returnKey) returnToList(current.current, entry, entries.current.get(entry.evidence.returnKey), change, deleted);
    else setEntry(active => ({...active, evidence:undefined, deletedPayment:change==='delete'?deleted:undefined, notice:change==='delete'?'deletedDone':active.notice}));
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
