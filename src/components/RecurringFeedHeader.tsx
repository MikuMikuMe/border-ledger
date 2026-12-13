import { useWebLanguage } from '../i18n/web-language';
import { CircleAlert, RefreshCw } from 'lucide-react';
import type { RecurringPage } from '../domain/recurring';
import type { FeedStatus } from './useRecurringFeed';

type Notice = { title: string; body?: string };
type HeaderProps = {
  status: FeedStatus;
  page: RecurringPage | null;
  error: string | null;
  hasSnapshot: boolean;
  load: () => void;
  onOpenConnections?: () => void;
};

const feedNotices: Record<Exclude<FeedStatus, 'ready'>, Notice> = {
  loading: { title: 'Loading recurring payments' },
  error: { title: 'Could not load recurring payments' },
};

const sourceNotices: Partial<Record<RecurringPage['state'], Notice>> = {
  waiting: { title: 'Waiting for the first recurring snapshot', body: 'Check again after your linked account finishes syncing.' },
  empty: { title: 'No recurring payments found', body: 'The latest snapshot has no recurring streams for this view.' },
  stale: { title: 'Showing the last good snapshot', body: 'The source was last checked more than a day ago.' },
  incomplete: { title: 'Recurring history is incomplete', body: 'The provider has only reported part of the history.' },
  unavailable: { title: 'Connect a source to see recurring payments', body: 'Link a supported account in Accounts & settings and let its first sync finish.' },
};

function providerMessage({ status, page, hasSnapshot }: HeaderProps) {
  if (status !== 'ready') return feedNotices[status];
  const state = page?.state ?? 'unavailable';
  if (state !== 'error') return sourceNotices[state];
  return {
    title: 'The recurring refresh needs attention',
    body: hasSnapshot ? 'Amounts use the last successful snapshot.' : 'Run-rate will be available after a successful source sync.',
  };
}

function RecoveryButton({ status, page, onOpenConnections, load }: HeaderProps) {
  const { t } = useWebLanguage();
  if (status === 'loading') return null;
  if (status === 'error') return <button type="button" className="quiet-button" onClick={load}>{t("Try again")}</button>;
  if ((page?.state ?? 'unavailable') === 'unavailable' && onOpenConnections) {
    return <button type="button" className="quiet-button" onClick={onOpenConnections}>{t("Review connections")}</button>;
  }
  return <button type="button" className="quiet-button" onClick={load}>{t("Refresh recurring feed")}</button>;
}

function ProviderNotice({ message, details, children, loading, failed }: {
  message: Notice | undefined;
  details: string;
  children: React.ReactNode;
  loading: boolean;
  failed: boolean;
}) {
  return <div className={failed ? 'recurring-state-panel is-error' : 'recurring-state-panel'} role={failed ? 'alert' : 'status'}>
    {loading ? <RefreshCw size={18} className="is-spinning" aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
    <div>
      {message && <strong>{message.title}</strong>}
      {message?.body && <p>{message.body}</p>}
      {details && <p>{details}</p>}
    </div>
    {children}
  </div>;
}

export function RecurringFeedHeader(props: HeaderProps) {
  const { t } = useWebLanguage();
  const { page, status, error, load } = props;
  const details = [page?.lastError ?? error, ...(page?.coverageWarnings ?? [])].filter(Boolean).join(' · ');
  const message = providerMessage(props);
  const hasNotice = Boolean(message || details);
  return <section className="panel recurring-stream-panel" aria-labelledby="recurring-streams-title">
    <div className="section-heading recurring-list-heading">
      <h2 id="recurring-streams-title">{t("Detected recurring payments")}</h2>
      {!hasNotice && <button type="button" className="quiet-button" onClick={load}>{t("Refresh recurring feed")} <RefreshCw size={14} /></button>}
    </div>
    {hasNotice && <ProviderNotice message={message} details={details} loading={status === 'loading'} failed={status === 'error' || page?.state === 'error'}>
      <RecoveryButton {...props} />
    </ProviderNotice>}
  </section>;
}
