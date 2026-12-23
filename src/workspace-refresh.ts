import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction} from 'react';
import type {LedgerApi} from './domain/api';
import {mapApiAccount, mapApiTransaction, type AppAccount} from './workspace-records';
import type {Transaction} from './domain/types';

type Snapshot = {accounts: AppAccount[]; transactions: Transaction[]; noticeCount: number | null};
const empty: Snapshot = {accounts: [], transactions: [], noticeCount: null};
export const RouteRefresh = createContext<{scope: object; revision: number; setReading: Dispatch<SetStateAction<number>>} | null>(null);

// Only the most recent query survives a tab change. Session or account changes retire its key.
export type RouteSnapshot<T> = WeakMap<object, {query: string; value: T}>;
export function useRouteSnapshot<T>(cache: RouteSnapshot<T>, api: LedgerApi, query: string) {
  const scope = useContext(RouteRefresh)?.scope ?? api;
  const [, setVersion] = useState(0);
  const publish = useCallback((value: T) => {
    cache.set(scope, {query, value});
    setVersion(n => n + 1);
  }, [cache, scope, query]);
  const current = cache.get(scope);
  return [current?.query === query ? current.value : null, publish, current?.value] as const;
}

// A button that goes away when pressed would drop the keyboard focus to the top of the page.
export const focusPage = () => document.getElementById('workspace')?.focus({preventScroll: true});

// A manual check also reloads the active page's own reads without remounting its editors.
export function useRouteRevision(reading = false) {
  const route = useContext(RouteRefresh);
  const setReading = route?.setReading;
  useLayoutEffect(() => {
    if (!reading || !setReading) return;
    setReading(n => n + 1);
    return () => setReading(n => n - 1);
  }, [reading, setReading]);
  return route?.revision ?? 0;
}

async function readWorkspace(api: LedgerApi): Promise<Snapshot> {
  const [accounts, payments] = await Promise.all([
    api<{accounts: Record<string, unknown>[]}>('/api/accounts'),
    api<{transactions: Record<string, unknown>[]; reviewCount?: number}>('/api/transactions'),
  ]);
  if (!Array.isArray(accounts.accounts) || !Array.isArray(payments.transactions)) throw Error('Incomplete workspace');
  return {
    accounts: accounts.accounts.map(mapApiAccount).filter(account => account !== null),
    transactions: payments.transactions.map(mapApiTransaction).filter(row => row !== null),
    noticeCount: payments.reviewCount ?? null,
  };
}

function useWorkspaceRead(api: LedgerApi) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [state, setState] = useState<'loading'|'ready'|'error'>('loading');
  const [revision, setRevision] = useState(0);
  const [failure, setFailure] = useState<unknown>(null);
  const active = useRef<Promise<Snapshot> | null>(null);

  // Post-write reads must supersede a check that started before the write committed.
  async function read(throwOnFailure = false, manual = false) {
    const request = readWorkspace(api);
    active.current = request;
    setState('loading');
    try {
      const next = await request;
      if (active.current !== request) return;
      setSnapshot(next);
      setState('ready');
      if (manual) setRevision(n => n + 1);
    } catch (cause) {
      if (active.current === request) {
        setFailure(cause);
        setState('error');
      }
      if (throwOnFailure === true) throw cause;
    } finally {
      if (active.current === request) active.current = null;
    }
  }

  useEffect(() => {
    void read();
    return () => {active.current = null;};
  }, [api]);
  return {snapshot,state,revision,read,active,failure};
}

// Only refresh controls subscribe. Route reads must still block gestures immediately.
function createRouteReads() {
  let count = 0;
  const listeners = new Set<() => void>();
  const pending = () => count > 0;
  function setReading(next: SetStateAction<number>) {
    const wasPending = pending();
    count = typeof next === 'function' ? next(count) : next;
    if (pending() !== wasPending) listeners.forEach(notify => notify());
  }
  function subscribe(notify: () => void) {
    listeners.add(notify);
    return () => { listeners.delete(notify); };
  }
  return {pending, setReading, subscribe};
}

export function useWorkspaceData(api: LedgerApi) {
  const {snapshot,state,revision,read,active,failure} = useWorkspaceRead(api);
  const [reads] = useState(createRouteReads);
  const accountIds = JSON.stringify(snapshot?.accounts.map(account=>account.id).sort());
  const scope = useMemo(() => ({}), [api,accountIds]);
  const route = useMemo(() => ({revision, setReading:reads.setReading, scope}), [revision,scope,reads]);
  const workspaceStatus = snapshot ? 'ready' : state;
  const failed = state === 'error';
  const busy = () => state === 'loading' || reads.pending();
  async function refreshWorkspace(throwOnFailure = false, manual = false) {
    const alreadyReading = busy() || active.current;
    if (manual && alreadyReading) return;
    return read(throwOnFailure,manual);
  }
  return {...(snapshot ?? empty), workspaceStatus, failed, failure, busy, subscribe:reads.subscribe, route, refreshWorkspace} as const;
}

// Pull down at the top of the scroll container to run the same manual refresh
// as the topbar command. Pointer and touch share one gesture; the manual
// refresh in useWorkspaceData already coalesces repeats (see above), and this
// hook additionally refuses to start or trigger while busy.
const PULL_TO_REFRESH_THRESHOLD = 72;
const PULL_TO_REFRESH_MAX_VISUAL = 96;
const PULL_GESTURE_SLOP = 8;

function pullAtTop(target: HTMLElement) {
  const scrollY = typeof window === 'undefined' ? 0 : window.scrollY;
  return target.scrollTop <= 0 && scrollY <= 0;
}

// Open sheets render inside the workspace but scroll on their own.
function pullOnInteractive(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest(
    'dialog,button,a,input,select,textarea,summary,[contenteditable="true"],[role="slider"]'));
}

export function usePullToRefresh(
  targetRef: React.RefObject<HTMLElement | null>,
  refresh: () => void | Promise<unknown>,
  busy: () => boolean,
) {
  const [pull, setPull] = useState(0);
  const refreshRef = useRef(refresh);
  const busyRef = useRef(busy);
  useEffect(() => { refreshRef.current = refresh; busyRef.current = busy; });

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let source: 'pointer' | 'touch' | null = null;
    let startX = 0;
    let startY = 0;
    let pointerId: number | null = null;

    const damped = (dy: number) => Math.min(Math.max(dy, 0) * 0.5, PULL_TO_REFRESH_MAX_VISUAL);
    const reset = () => { source = null; pointerId = null; setPull(0); };
    const trigger = (dy: number) => {
      // Coalescing lives in refreshWorkspace; still guard here so a pull
      // released during a refresh never queues a second gesture.
      if (dy >= PULL_TO_REFRESH_THRESHOLD && !busyRef.current()) void refreshRef.current();
    };
    const horizontal = (dx: number, dy: number) => Math.abs(dx) > PULL_GESTURE_SLOP && Math.abs(dx) > Math.abs(dy);

    function canStart(event: Event) {
      if (source || busyRef.current()) return false;
      return pullAtTop(target!) && !pullOnInteractive(event.target);
    }

    function onPointerDown(event: PointerEvent) {
      // Native panning can cancel a touch pointer while touch events continue.
      if (event.pointerType === 'touch' && 'TouchEvent' in window) return;
      // Dragging a mouse selects text.
      if (event.pointerType === 'mouse') return;
      if (!canStart(event)) return;
      source = 'pointer';
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
    }
    function move(event: Event, point: PointerEvent | Touch) {
      const dx = point.clientX - startX;
      const dy = point.clientY - startY;
      if (horizontal(dx, dy)) { reset(); return; }
      if (dy > PULL_GESTURE_SLOP && pullAtTop(target!)) event.preventDefault();
      setPull(damped(dy));
    }
    function release(point: PointerEvent | Touch) {
      const dy = point.clientY - startY;
      const dx = point.clientX - startX;
      reset();
      if (!horizontal(dx, dy)) trigger(dy);
    }
    function onPointerMove(event: PointerEvent) {
      if (event.pointerId === pointerId) move(event, event);
    }
    function onPointerUp(event: PointerEvent) {
      if (event.pointerId === pointerId) release(event);
    }
    function onPointerCancel(event: PointerEvent) {
      if (event.pointerId === pointerId) reset();
    }
    function onTouchStart(event: TouchEvent) {
      if (event.touches.length !== 1) return onTouchCancel();
      if (!canStart(event)) return;
      source = 'touch';
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
    }
    function onTouchMove(event: TouchEvent) {
      if (event.touches.length !== 1) return onTouchCancel();
      if (source !== 'touch') return;
      move(event, event.touches[0]);
    }
    function onTouchEnd(event: TouchEvent) {
      if (source !== 'touch') return;
      const touch = event.changedTouches[0];
      if (touch) release(touch);
      else reset();
    }
    function onTouchCancel() {
      if (source === 'touch') reset();
    }

    target.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    window.addEventListener('blur', reset);
    target.addEventListener('touchstart', onTouchStart, {passive: true});
    target.addEventListener('touchmove', onTouchMove, {passive: false});
    target.addEventListener('touchend', onTouchEnd);
    target.addEventListener('touchcancel', onTouchCancel);
    return () => {
      target.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerCancel, true);
      window.removeEventListener('blur', reset);
      target.removeEventListener('touchstart', onTouchStart);
      target.removeEventListener('touchmove', onTouchMove);
      target.removeEventListener('touchend', onTouchEnd);
      target.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [targetRef]);

  return pull;
}
