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
      if (active.current === request) setState('error');
      if (throwOnFailure === true) throw cause;
    } finally {
      if (active.current === request) active.current = null;
    }
  }

  useEffect(() => {
    void read();
    return () => {active.current = null;};
  }, [api]);
  return {snapshot,state,revision,read,active};
}

export function useWorkspaceData(api: LedgerApi) {
  const {snapshot,state,revision,read,active} = useWorkspaceRead(api);
  const [reading, setReading] = useState(0);
  const accountIds = JSON.stringify(snapshot?.accounts.map(account=>account.id).sort());
  const scope = useMemo(() => ({}), [api,accountIds]);
  const route = useMemo(() => ({revision, setReading, scope}), [revision,scope]);
  const workspaceStatus = snapshot ? 'ready' : state;
  const failed = state === 'error';
  const busy = state === 'loading' || reading > 0;
  async function refreshWorkspace(throwOnFailure = false, manual = false) {
    const alreadyReading = busy || active.current;
    if (manual && alreadyReading) return;
    return read(throwOnFailure,manual);
  }
  return {...(snapshot ?? empty), workspaceStatus, failed, busy, route, refreshWorkspace} as const;
}
