import { useEffect, useState } from 'react';
import { LedgerApiError } from '../domain/api';
import type { RecurringClassification, RecurringPage, RecurringSummary } from '../domain/recurring';
import type { Currency } from '../domain/types';
import { useLedgerApi } from './PrivateSession';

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

function mergePages(current: RecurringPage | null, next: RecurringPage): RecurringPage {
  if (current === null) return next;
  return {
    ...current,
    streams: [...current.streams, ...next.streams],
    nextCursor: next.nextCursor,
    coverageWarnings: [...new Set([...current.coverageWarnings, ...next.coverageWarnings])],
  };
}

export function useRecurringFeed({ today, startDate, endDate }: RecurringRange) {
  const ledgerApi = useLedgerApi();
  const [page, setPage] = useState<RecurringPage | null>(null);
  const [summary, setSummary] = useState<RecurringSummary | null>(null);
  const [status, setStatus] = useState<FeedStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<RecurringFilters['currency']>('all');
  const [classification, setClassification] = useState<RecurringFilters['classification']>('all');
  const [reloadToken, setReloadToken] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const load = () => setReloadToken((value) => value + 1);

  const loadMore = async () => {
    if (!page?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    const params = recurringQuery({ limit: '50', today, cursor: page.nextCursor }, { currency, classification });
    try {
      const nextPage = await ledgerApi<RecurringPage>(`/api/recurring?${params.toString()}`);
      setPage((current) => mergePages(current, nextPage));
    } catch (reason: unknown) {
      setLoadMoreError(errorMessage(reason));
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    const filters = { currency, classification };
    const params = recurringQuery({ limit: '50', today }, filters);
    const summaryParams = recurringQuery({ start: startDate, end: endDate, today }, filters);
    void Promise.all([
      ledgerApi<RecurringPage>(`/api/recurring?${params.toString()}`),
      ledgerApi<RecurringSummary>(`/api/recurring/summary?${summaryParams.toString()}`),
    ]).then(([nextPage, nextSummary]) => {
      if (cancelled) return;
      setPage(nextPage);
      setSummary(nextSummary);
      setStatus('ready');
    }).catch((reason: unknown) => {
      if (cancelled) return;
      setStatus('error');
      setError(errorMessage(reason));
    });
    return () => { cancelled = true; };
  }, [classification, currency, endDate, reloadToken, startDate, today]);

  return { page, summary, status, error, currency, setCurrency, classification, setClassification, load, loadMore, loadingMore, loadMoreError };
}
