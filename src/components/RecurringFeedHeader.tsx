import { systemMessage, type MessageKey } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import { CircleAlert, RefreshCw } from 'lucide-react';
import type { RecurringPage } from '../domain/recurring';
import type { FeedStatus } from './useRecurringFeed';

type NoticeKey = Exclude<MessageKey, `${string}{${string}`>;
type Notice = { titleKey: NoticeKey; bodyKey?: NoticeKey };
type HeaderProps = {
  status: FeedStatus;
  page: RecurringPage | null;
  error: string | null;
  hasSnapshot: boolean;
  load: () => void;
  onOpenConnections?: () => void;
};

const feedNotices: Record<Exclude<FeedStatus, 'ready'>, Notice> = {
  loading: { titleKey: 'Loading recurring payments' },
  error: { titleKey: 'Could not load recurring payments' },
};

const sourceNotices: Partial<Record<RecurringPage['state'], Notice>> = {
  waiting: { titleKey: 'Waiting for the first recurring snapshot', bodyKey: 'Check again after your linked account finishes syncing.' },
  empty: { titleKey: 'No recurring payments found', bodyKey: 'The latest snapshot has no recurring streams for this view.' },
  stale: { titleKey: 'Showing the last good snapshot', bodyKey: 'The source was last checked more than a day ago.' },
  incomplete: { titleKey: 'Recurring history is incomplete', bodyKey: 'The provider has only reported part of the history.' },
  unavailable: { titleKey: 'Connect a source to see recurring payments', bodyKey: 'Link a supported account in Accounts & settings and let its first sync finish.' },
};

function providerMessage({ status, page, hasSnapshot }: HeaderProps): Notice | undefined {
  // A reload with a snapshot already on screen keeps the ready notice; only a first load speaks.
  if (status === 'loading' && hasSnapshot) return undefined;
  if (status !== 'ready') return feedNotices[status];
  const state = page?.state ?? 'unavailable';
  if (state !== 'error') return sourceNotices[state];
  return {
    titleKey: 'The recurring refresh needs attention',
    bodyKey: hasSnapshot ? 'Amounts use the last successful snapshot.' : 'Run-rate will be available after a successful source sync.',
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
  const { t } = useWebLanguage();
  return <div className={failed ? 'recurring-state-panel is-error' : 'recurring-state-panel'} role={failed ? 'alert' : 'status'}>
    {loading ? <RefreshCw size={18} className="is-spinning" aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
    <div>
      {message && <strong>{t(message.titleKey)}</strong>}
      {message?.bodyKey && <p>{t(message.bodyKey)}</p>}
      {details && <p>{details}</p>}
    </div>
    {children}
  </div>;
}

export function RecurringFeedHeader(props: HeaderProps) {
  const { t } = useWebLanguage();
  const { page, status, error, load } = props;
  const details = [page?.lastError ?? error, ...(page?.coverageWarnings ?? [])].filter((value): value is string => Boolean(value)).map(value => systemMessage(t, value)).join(' · ');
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
