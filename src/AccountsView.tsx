import {accountBalance,accountCopy,accountTime} from '../shared/i18n/pulse-accounts';
import {formatMoney} from './domain/format';
import './accounts.css';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {ArrowUpRight,FileUp,Landmark,MoreHorizontal,RefreshCw,ShieldCheck,X} from 'lucide-react';
import {systemMessage} from '../shared/i18n';
import {useWebLanguage} from './i18n/web-language';
import {LanguagePicker} from './i18n/LanguagePicker';
import {useDismissible} from './components/useDismissible';
import {CategoryManager} from './components/CategoryManager';
import {LunchFlowSection} from './lunchflow';
import {PulsePreferences} from './components/PulsePreferences';
import type {SettingsIdentity} from '../shared/pulse-settings-editor';
import type {LedgerApi} from './domain/api';
import type {PlaidAccountMetadata} from './plaid-link';
import type {AppAccount} from './workspace-records';
import {supportedCurrencyCodes,type CurrencyCode} from './domain/currencies';
import type {ReportingTimezone,WeekStartsOn} from './domain/reporting';
import type {View} from './workspace-navigation';

export interface PendingPlaidConnection {
  publicToken: string;
  institutionName: string | null;
  accounts: PlaidAccountMetadata[];
}

function PlaidAccountSelectionDialog({
  connection,
  busy,
  onConfirm,
  onCancel,
}: {
  connection: PendingPlaidConnection;
  busy: boolean;
  onConfirm: (accountIds: string[]) => void;
  onCancel: () => void;
}) {
  const { t } = useWebLanguage();
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[]);

  return <section className="plaid-selection-dialog" aria-labelledby="plaid-account-selection-title">
    <div className="section-heading"><div><p className="eyebrow">{t("PLAID ACCOUNT ACCESS")}</p><h2 ref={heading} tabIndex={-1} id="plaid-account-selection-title">{t("Choose which accounts to connect")}</h2></div><ShieldCheck size={20} className="section-icon" /></div>
    <p className="plaid-selection-copy">{t('{institution} returned these accounts. Only the ones you choose will be stored and synced.', {institution: connection.institutionName ?? t('Bank')})}</p>
    <div className="plaid-account-list">
      {connection.accounts.map((account) => {
        const checked = selectedAccountIds.includes(account.id);
        return <label key={account.id} className={`plaid-account-option ${checked ? 'is-selected' : ''}`}>
          <input type="checkbox" disabled={busy} checked={checked} onChange={() => setSelectedAccountIds((current) => checked ? current.filter((id) => id !== account.id) : [...current, account.id])} />
          <span><strong>{account.name}</strong><small>{account.type}{account.subtype ? ` · ${account.subtype}` : ''}{account.mask ? ` ·••${account.mask}` : ''}</small></span>
        </label>;
      })}
    </div>
    <div className="plaid-selection-actions"><button type="button" className="quiet-button" onClick={onCancel} disabled={busy}>{t("Cancel")}</button><button type="button" className="primary-button" onClick={() => onConfirm(selectedAccountIds)} disabled={busy || selectedAccountIds.length === 0}>{busy ? t("Saving secure connection…") : t(selectedAccountIds.length === 1 ? 'Connect {count} account' : 'Connect {count} accounts', {count: selectedAccountIds.length})} <ArrowUpRight size={15} /></button></div>
  </section>;
}

export type ReportingField = 'weekStartsOn' | 'reportingTimezone' | 'preferredCurrency';

export function AccountsView({
  api,
  identity,
  accounts,
  connectionBusy,
  connectionNotice,
  connectionNoticeError,
  pendingConnection,
  reportingTimezone,
  weekStartsOn,
  preferredCurrency,
  preferencesBusy,
  reportingFailure,
  onReportingPreferencesChange,
  onConnect,
  onConfirmConnection,
  onCancelConnection,
  onSync,
  onDisconnect,
  onNavigate,
  onWorkspaceRefresh,
}: {
  api: LedgerApi;
  identity: SettingsIdentity|null;
  accounts: AppAccount[];
  connectionBusy: boolean;
  connectionNotice: string | null;
  connectionNoticeError: boolean;
  pendingConnection: PendingPlaidConnection | null;
  reportingTimezone: ReportingTimezone;
  weekStartsOn: WeekStartsOn;
  preferredCurrency: CurrencyCode | null;
  preferencesBusy: boolean;
  reportingFailure: {field: ReportingField; detail: string | null} | null;
  onReportingPreferencesChange: (next: { field: ReportingField; reportingTimezone: ReportingTimezone; weekStartsOn: WeekStartsOn; preferredCurrency: CurrencyCode | null }) => void;
  onConnect: () => void;
  onConfirmConnection: (accountIds: string[]) => void;
  onCancelConnection: () => void;
  onSync: (itemId?:string) => void;
  onDisconnect: (itemId: string, institution: string) => void;
  onNavigate: (view: View) => void;
  onWorkspaceRefresh: () => Promise<void>;
}) {
  const { t } = useWebLanguage();
  const [policyOpen, setPolicyOpen] = useState(false);
  const errorId = useId();
  const errorRef = useRef<HTMLParagraphElement>(null);
  const pendingSelect = useRef<HTMLSelectElement | null>(null);
  useLayoutEffect(() => {
    if (preferencesBusy) return;
    const select = pendingSelect.current;
    pendingSelect.current = null;
    if (select?.isConnected && document.activeElement === document.body) select.focus({preventScroll: true});
  }, [preferencesBusy]);
  useEffect(() => {
    if (reportingFailure) errorRef.current?.scrollIntoView?.({block: 'nearest'});
  }, [reportingFailure]);
  const failure = reportingFailure && <p id={errorId} role="alert" ref={errorRef} className="reporting-error">
    {t("We couldn’t confirm the save. Try again.")}
    {reportingFailure.detail && ' ' + systemMessage(t, reportingFailure.detail)}
  </p>;

  return <>
    <h1 className="compact-page-title">{t("Accounts & settings")}</h1>
    {accounts.length ? <section className="account-grid" aria-label={t("Accounts")}>
      {accounts.map((account) => <AccountCard key={account.id} account={account} connectionBusy={connectionBusy} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} />)}
    </section> : null}
    {identity&&<PulsePreferences key={JSON.stringify([identity.userId,identity.ledgerId])} api={api} identity={identity} onAnalysis={()=>onNavigate('analysis')}/>}
    <LanguagePicker setting />
    <nav className="account-settings-links" aria-label={t("Account settings")}>
      <a className="text-button" href="#reporting-settings">{t("Currency and dates")}</a>
      <a className="text-button" href="#category-settings">{t("Categories")}</a>
      <a className="text-button" href="#data-policy">{t("Data policy")}</a>
    </nav>
    <div className="account-providers">
    {pendingConnection ? <PlaidAccountSelectionDialog connection={pendingConnection} busy={connectionBusy} onConfirm={onConfirmConnection} onCancel={onCancelConnection} /> : null}
    <section className="panel add-account-card">
      <h2>{t("Plaid bank connection")}</h2>
      <p>{t("Connect a supported bank through Plaid. Bank credentials stay with your bank or Plaid.")}</p>
      {connectionNotice ? <div className={`connection-notice ${connectionNoticeError ? 'is-error' : ''}`} role="status">{connectionNotice}</div> : null}
      <div className="account-connection-actions">
        <button type="button" className="outline-button" onClick={onConnect} disabled={connectionBusy||!!pendingConnection}><Landmark size={16} />{connectionBusy ? t("Opening secure link…") : t("Start bank connection")}</button>
        <button type="button" className="quiet-button" onClick={()=>onSync()} disabled={connectionBusy||!!pendingConnection}><RefreshCw size={16} className={connectionBusy ? 'is-spinning' : undefined} /> {t("Refresh Plaid bank data")}</button>
      </div>
    </section>
    <LunchFlowSection onWorkspaceRefresh={onWorkspaceRefresh} />
    </div>
    <section className="settings-layout">
      <section id="reporting-settings" className="panel settings-panel" tabIndex={-1}
        onChangeCapture={({target}) => {
          if (target instanceof HTMLSelectElement && target === document.activeElement) pendingSelect.current = target;
        }}>
        <h2>{t("Currency and dates")}</h2>
        <div className="settings-row">
          <div><strong>{t("Currency for totals")}</strong><span>{t("Used by Overview and AI analysis. Original amounts and missing rates stay visible.")}</span>{reportingFailure?.field === 'preferredCurrency' && failure}</div>
          <select value={preferredCurrency ?? ''} disabled={preferencesBusy} aria-describedby={reportingFailure?.field === 'preferredCurrency' ? errorId : undefined} onChange={(event) => onReportingPreferencesChange({ field: 'preferredCurrency', reportingTimezone, weekStartsOn, preferredCurrency: event.target.value ? event.target.value as CurrencyCode : null })} aria-label={t("Currency for totals")}>
            <option value="">{t("No conversion")}</option>{supportedCurrencyCodes.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </div>
        <div className="settings-row">
          <div><strong>{t("Time zone")}</strong><span>{t("Sets when a new day starts. Transaction dates stay the same.")}</span>{reportingFailure?.field === 'reportingTimezone' && failure}</div>
          <select value={reportingTimezone} disabled={preferencesBusy} aria-describedby={reportingFailure?.field === 'reportingTimezone' ? errorId : undefined} onChange={(event) => onReportingPreferencesChange({ field: 'reportingTimezone', reportingTimezone: event.target.value as ReportingTimezone, weekStartsOn, preferredCurrency })} aria-label={t("Time zone")}>
            {(['America/Toronto','Asia/Shanghai'] satisfies ReportingTimezone[]).map(zone=><option key={zone} value={zone}>{zone === 'America/Toronto' ? t('Toronto') : t('Shanghai')}</option>)}
          </select>
        </div>
        <div className="settings-row">
          <div><strong>{t("Week starts on")}</strong>{reportingFailure?.field === 'weekStartsOn' && failure}</div>
          <select value={weekStartsOn} disabled={preferencesBusy} aria-describedby={reportingFailure?.field === 'weekStartsOn' ? errorId : undefined} onChange={(event) => onReportingPreferencesChange({ field: 'weekStartsOn', reportingTimezone, weekStartsOn: event.target.value as WeekStartsOn, preferredCurrency })} aria-label={t("Week starts on")}>
            <option value="monday">{t("Monday")}</option><option value="sunday">{t("Sunday")}</option>
          </select>
        </div>
      </section>
      <section id="data-policy" className="panel privacy-panel" tabIndex={-1}>
        <h2>{t("Data policy")}</h2>
        <button type="button" className="text-button" onClick={() => setPolicyOpen((open) => !open)} aria-expanded={policyOpen} aria-controls="data-policy-details">
          {policyOpen ? t("Hide the data policy") : t("Read the data policy")} <ArrowUpRight size={14} />
        </button>
        {policyOpen ? <div id="data-policy-details" className="policy-details" role="region" aria-label={t("Data policy")}>
          <strong>{t("This browser never receives bank passwords.")}</strong>
          <span>{t("Bank statements are read on this device before you check them. Cloudflare Access protects your private workspace.")}</span>
        </div> : null}
      </section>
      <div id="category-settings" className="panel category-settings-panel" tabIndex={-1}><CategoryManager api={api} onChanged={() => { void onWorkspaceRefresh(); }} /></div>
    </section>
  </>;
}

const accountConnectionLabels = {
  connected: 'Connected', import_only: 'Statement imports', needs_attention: 'Connection needs attention',
} as const satisfies Record<AppAccount['status'], string>;

function providerName(plaid:boolean,lunchFlow:boolean){
  if(lunchFlow)return ' · Lunch Flow';
  return plaid?' · Plaid':'';
}

function AccountCard({ account, connectionBusy, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; onSync: (itemId?:string) => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  const {t,language}=useWebLanguage();
  const balance=accountBalance(account,language);
  const last=accountTime(account.lastSyncedAt,language);
  const isConnected = account.status !== 'import_only';
  const isLunchFlow = account.provider === 'lunchflow';
  const isPlaid = account.provider === 'plaid' || (account.provider === null && Boolean(account.plaidItemId));
  const providerSuffix = providerName(isPlaid,isLunchFlow);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const {container:optionsRef,dismiss:dismissOptions}=useDismissible(optionsOpen,()=>setOptionsOpen(false));
  const optionsId = useId();
  const optionsPanelId = `${optionsId}-panel`;
  const optionsTitleId = `${optionsId}-title`;

  return (
    <div className="account-card" ref={optionsRef}>
      <div className="account-card-top">
        <div className="account-identity">
          <Landmark size={22} aria-hidden="true"/>
          <div><h2>{account.name}</h2>
            <p className="account-institution">{account.institution}{providerSuffix} · {account.currency} {systemMessage(t, account.kind)}</p>
            <p className="account-health"><span className={account.status}>{t(accountConnectionLabels[account.status])}</span>
              {last?' · '+t('Last synced {date}',{date:last}):isConnected?' · '+t('No successful sync yet'):null}
            </p>
          </div>
        </div>
        <div className="account-balance">{balance?<><strong>{formatMoney(Number(balance.minor),account.currency,{currencyDisplay:'code'},language)}</strong><span>{balance.label}</span></>:accountCopy(language,'unavailable')}</div>
        <div className="account-card-foot"><button type="button" className={`icon-button ${optionsOpen ? 'is-active' : ''}`} aria-label={t(optionsOpen ? 'Close {account} options' : 'Open {account} options', {account: account.name})} aria-expanded={optionsOpen} aria-controls={optionsPanelId} onClick={() => setOptionsOpen((open) => !open)}><MoreHorizontal size={17} aria-hidden="true" /></button></div>
      </div>
      {optionsOpen ? <AccountOptions account={account} connectionBusy={connectionBusy} isConnected={isConnected} isLunchFlow={isLunchFlow} isPlaid={isPlaid} optionsPanelId={optionsPanelId} optionsTitleId={optionsTitleId} onClose={dismissOptions} onSync={onSync} onDisconnect={(item,name)=>{dismissOptions();onDisconnect(item,name);}} onNavigate={onNavigate} /> : null}
    </div>
  );
}

function AccountOptionsActions({ account, connectionBusy, isConnected, isLunchFlow, isPlaid, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; isConnected: boolean; isLunchFlow: boolean; isPlaid: boolean; onSync: (itemId?:string) => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  const { t } = useWebLanguage();
  if (isConnected && isPlaid) return <><button type="button" className="outline-button" onClick={()=>onSync(account.plaidItemId??undefined)} disabled={connectionBusy}><RefreshCw size={15} className={connectionBusy ? 'is-spinning' : undefined} />{connectionBusy ? t("Refreshing Plaid…") : t("Refresh Plaid bank data")}</button>{account.plaidItemId ? <button type="button" className="quiet-button disconnect-button" onClick={() => onDisconnect(account.plaidItemId!, account.institution)} disabled={connectionBusy}>{t("Disconnect Plaid connection")}</button> : null}</>;
  if (isLunchFlow&&isConnected) return <a className="text-button" href="#lunch-flow">{t("Use the Lunch Flow controls below to refresh this account.")}</a>;
  if (!isConnected) return <button type="button" className="outline-button" onClick={() => onNavigate('imports')}><FileUp size={15} />{t("Open import & review")} <ArrowUpRight size={15} /></button>;
  return null;
}

function AccountOptions({ account, connectionBusy, isConnected, isLunchFlow, isPlaid, optionsPanelId, optionsTitleId, onClose, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; isConnected: boolean; isLunchFlow: boolean; isPlaid: boolean; optionsPanelId: string; optionsTitleId: string; onClose: () => void; onSync: (itemId?:string) => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  const { t } = useWebLanguage();
  return <section id={optionsPanelId} className="account-options" role="region" aria-labelledby={optionsTitleId}>
    <div className="account-options-heading">
      <h3 id={optionsTitleId}>{t("Account options")}</h3>
      <button type="button" className="icon-button" aria-label={t("Close account options")} onClick={onClose}><X size={16} /></button>
    </div>
    <AccountOptionsActions account={account} connectionBusy={connectionBusy} isConnected={isConnected} isLunchFlow={isLunchFlow} isPlaid={isPlaid} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} />
  </section>;
}

