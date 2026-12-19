import { useEffect, useRef, useState } from 'react';
import { LedgerApiError } from '../domain/api';
import type { RecurringClassification, RecurringPage, RecurringSummary } from '../domain/recurring';
import type { Currency } from '../domain/types';
import { useLedgerApi } from './PrivateSession';
import {useRouteRevision,useRouteSnapshot,type RouteSnapshot} from '../workspace-refresh';

export type FeedStatus = 'loading' | 'ready' | 'error';

type RecurringFilters = { currency: Currency | 'all'; classification: RecurringClassification | 'all' };
type RecurringRange = { today: string; startDate: string; endDate: string };

function errorMessage(error: unknown) {
  if (error instanceof LedgerApiError && error.status === 401) return 'This private recurring feed needs Cloudflare Access before it can open.';
  if (error instanceof Error) return error.message;
  return 'The recurring feed could not be loaded.';
}

function recurringQuery(values: Record<string, string>, { currency, classification }: RecurringFilters) {
  const query = new URLSearchParams(values);
  if (currency !== 'all') query.set('currency', currency);
  if (classification !== 'all') query.set('classification', classification);
  return query;
}

function mergePages(current: RecurringPage, next: RecurringPage): RecurringPage {
  return {
    ...current,
    streams: [...current.streams, ...next.streams],
    nextCursor: next.nextCursor,
    coverageWarnings: [...new Set([...current.coverageWarnings, ...next.coverageWarnings])],
  };
}

type Snapshot = {scope:string; page:RecurringPage; summary:RecurringSummary};
const lastFeed:RouteSnapshot<Snapshot>=new WeakMap();

function useStreamPaging(snapshot:Snapshot|null, onPage:(value:Snapshot)=>void, params:string) {
  const api=useLedgerApi();
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    setLoadingMore(false);
    setLoadMoreError(null);
    return () => { generation.current++; };
  }, [snapshot]);
  async function loadMore(){
    if (!snapshot?.page.nextCursor || loadingMore) return;
    const request = generation.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    const cursor = encodeURIComponent(snapshot.page.nextCursor);
    try {
      const next = await api<RecurringPage>(`/api/recurring?${params}&cursor=${cursor}`);
      if (generation.current === request) onPage({...snapshot, page:mergePages(snapshot.page, next)});
    } catch (reason: unknown) {
      if (generation.current === request) setLoadMoreError(errorMessage(reason));
    } finally {
      if (generation.current === request) setLoadingMore(false);
    }
  }
  return {loadMore,loadingMore,loadMoreError};
}

export function useRecurringFeed({ today, startDate, endDate }: RecurringRange) {
  const ledgerApi = useLedgerApi();
  const [status, setStatus] = useState<FeedStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<RecurringFilters['currency']>('all');
  const [classification, setClassification] = useState<RecurringFilters['classification']>('all');
  const [reloadToken, setReloadToken] = useState(0);
  const revision=useRouteRevision(status==='loading');

  const params = recurringQuery({limit:'50', today}, {currency,classification}).toString();
  const scope = recurringQuery({start:startDate, end:endDate, today}, {currency,classification}).toString();
  const [visible,setSnapshot]=useRouteSnapshot(lastFeed,ledgerApi,scope);
  const paging = useStreamPaging(status === 'ready' ? visible : null, setSnapshot, params);
  const load = () => setReloadToken(value => value + 1);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    void Promise.all([
      ledgerApi<RecurringPage>(`/api/recurring?${params}`),
      ledgerApi<RecurringSummary>(`/api/recurring/summary?${scope}`),
    ]).then(([nextPage, nextSummary]) => {
      if (cancelled) return;
      setSnapshot({scope,page:nextPage,summary:nextSummary});
      setStatus('ready');
    }).catch((reason: unknown) => {
      if (cancelled) return;
      setStatus('error');
      setError(errorMessage(reason));
    });
    return () => { cancelled = true; };
  }, [ledgerApi, params, reloadToken, scope, revision, setSnapshot]);

  return { page:visible?.page ?? null, summary:visible?.summary ?? null, status, error, currency, setCurrency, classification, setClassification, load, ...paging };
}
