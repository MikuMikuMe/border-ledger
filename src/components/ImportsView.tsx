import { systemMessage, translatePlural } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import { ArrowUpRight, UploadCloud, X } from 'lucide-react';
import { useRef, useState, type RefObject } from 'react';
import type { LedgerApi } from '../domain/api';
import {fileCopy} from '../../shared/i18n/pulse-files';
import type {StatementPreview, useStatementDraft} from './useStatementDraft';
import './statement-import.css';
import type { Account, Transaction } from '../domain/types';
import { LedgerReview } from './TransactionRecords';
import { TransactionDetail } from './TransactionDetail';
import { TransactionTable } from './TransactionTable';

function statementIssue({t,language}:ReturnType<typeof useWebLanguage>,error:string) {
  const row = /^Row (\d+): (.+)$/.exec(error);
  if(!row)return systemMessage(t,error);
  return t('Row {row}: {reason}', {row:row[1],reason:row[2]==='unmatched quotation marks.'?fileCopy(language,'badCsv'):systemMessage(t,row[2])});
}

function PreviewStatus({language,rowCount,issueCount}:{language:ReturnType<typeof useWebLanguage>['language'];rowCount:number;issueCount:number}){
  if(!issueCount)return <p role="status">{translatePlural(language, { one: '{count} row ready', other: '{count} rows ready' }, rowCount)}</p>;
  return <p role="status">{[
    translatePlural(language, { one: '{count} valid row', other: '{count} valid rows' }, rowCount),
    translatePlural(language, { one: '{count} issue to fix', other: '{count} issues to fix' }, issueCount),
  ].join(' · ')}</p>;
}

function PreviewBody({locale,preview,saving,onCommit}:{locale:ReturnType<typeof useWebLanguage>;preview:StatementPreview;saving:boolean;onCommit():void}){
  const {t,language}=locale;
  const rowCount=preview.transactions.length;
  if(preview.errors.length)return <div className="statement-issues">
    <p>{t("Correct the CSV and choose it again.")}</p>
    <ul>{preview.errors.slice(0,100).map((error) => <li key={error}>{statementIssue(locale,error)}</li>)}</ul>
  </div>;
  if(!rowCount)return <p>{t("The CSV has no transactions. Choose a statement with data rows.")}</p>;
  return <button type="button" className="primary-button" onClick={onCommit} disabled={saving}>
    {saving ? t("Saving…") : translatePlural(language, { one: 'Commit {count} row', other: 'Commit {count} rows' }, rowCount)} <ArrowUpRight size={15} />
  </button>;
}

function ImportPreviewPanel({preview,destination,saving,onClear,onCommit}: {preview:StatementPreview; destination:ImportAccount; saving:boolean; onClear:()=>void; onCommit:()=>void}) {
  const locale=useWebLanguage();
  const {t,language}=locale;
  const rowCount = preview.transactions.length;
  const tooMany=rowCount>500;
  return <section className="panel table-panel statement-preview" aria-labelledby="statement-preview-title">
    <div className="table-heading">
      <div className="section-heading">
        <h2 id="statement-preview-title">{t("Statement preview")}</h2>
        <button type="button" className="quiet-button" disabled={saving} onClick={onClear}>{t("Clear preview")} <X size={14} /></button>
      </div>
      <p className="statement-filename">{preview.filename}</p>
      <p>{accountName(destination)}</p>
      <p>{fileCopy(language,'expires')} {new Date(preview.expires).toLocaleString(language,{dateStyle:'medium',timeStyle:'short'})}</p>
      {tooMany?<p role="alert">{fileCopy(language,'limit')}</p>:<>
        <PreviewStatus language={language} rowCount={rowCount} issueCount={preview.errors.length}/>
        <PreviewBody locale={locale} preview={preview} saving={saving} onCommit={onCommit}/>
      </>}
    </div>
    {rowCount&&!tooMany ? <TransactionTable transactions={preview.transactions} compact /> : null}
  </section>;
}

type ImportAccount=Pick<Account,'id'|'name'|'institution'|'currency'>;
type Draft=ReturnType<typeof useStatementDraft>;
const accountName=(account:ImportAccount)=>[account.institution,account.name,account.currency].join(' · ');

function AccountPickerSelect({statement,accounts,onClearNotice}:{statement:Draft;accounts:ImportAccount[];onClearNotice():void}){
  const {t}=useWebLanguage();
  const {account,phase}=statement;
  return <label className="account-select">
    <span>{t("Import into")}</span>
    <select value={account?.id ?? ''} disabled={!accounts.length||phase!==null} onChange={(event) => { statement.select(event.target.value); onClearNotice(); }}>
      {!account ? <option value="">{t("No accounts available")}</option> : null}
      {accounts.map((item) => <option key={item.id} value={item.id}>{accountName(item)}</option>)}
    </select>
  </label>;
}

function StatementDropzone({statementInput,disabled,onFile}:{
  statementInput:RefObject<HTMLInputElement|null>;disabled:boolean;onFile(file:File):void;
}){
  const {t}=useWebLanguage();
  const [dragActive,setDragActive]=useState(false);
  return <label className={`dropzone${dragActive ? ' is-dragging' : ''}`}
    onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragActive(true); }}
    onDragLeave={() => setDragActive(false)}
    onDrop={(event) => { event.preventDefault(); setDragActive(false); const file = event.dataTransfer.files[0]; if (file) onFile(file); }}
  >
    <input ref={statementInput} type="file" accept=".csv,text/csv" aria-label={t("Statement CSV")} aria-describedby="statement-format" disabled={disabled}
      onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onFile(file); }} />
    <UploadCloud size={20} aria-hidden="true" />
    <strong>{t("Choose a statement CSV")}</strong>
    <span>{t("or drop it here")}</span>
  </label>;
}

function StatementPicker({statement,accounts,statementInput,onClearNotice}:{
  statement:Draft;
  accounts:ImportAccount[];
  statementInput:RefObject<HTMLInputElement|null>;
  onClearNotice():void;
}){
  const {t}=useWebLanguage();
  const fileInputDisabled=!statement.account||statement.phase!==null;
  function loadFile(file:File){
    onClearNotice();
    void statement.loadFile(file);
  }

  return <section className="import-panel" id="statement-import" tabIndex={-1}>
    <h2>{t("Import a statement")}</h2>
    <AccountPickerSelect statement={statement} accounts={accounts} onClearNotice={onClearNotice}/>
    <StatementDropzone statementInput={statementInput} disabled={fileInputDisabled} onFile={loadFile}/>
    <p id="statement-format" className="import-format">{t("UTF-8 CSV up to 10 MiB. Include Date, Description and Amount. Currency defaults to the selected account when the column is omitted.")}</p>
    <PickerStatus statement={statement}/>
  </section>;
}

function PickerStatus({statement}:{statement:Draft}){
  const {t,language}=useWebLanguage();
  const {phase,failure}=statement;
  return <>
    {phase === 'reading'&&<div role="status">{t("Reading statement…")}
      <button type="button" className="text-button" onClick={()=>statement.clear()}>{t('Cancel')}</button></div>}
    {failure&&<p role="alert">{failure==='oversized'?systemMessage(t,'Statement files are limited to 10 MiB.'):fileCopy(language,failure)}</p>}
  </>;
}

function ImportNotice({notice,complete,onDismiss}:{notice:string|null;complete:boolean;onDismiss():void}){
  const {t,language}=useWebLanguage();
  if(!notice)return null;
  return <div className="notice-banner statement-notice" role="status">
    <span>{systemMessage(t,notice)}</span>
    {complete&&<a className="text-button" href="#ledger-review-title" onClick={event=>{
      event.preventDefault();
      document.getElementById('ledger-review-title')?.focus();
    }}>{fileCopy(language,'review')}</a>}
    <button type="button" className="icon-button" onClick={onDismiss} aria-label={t("Dismiss import notice")}><X size={16} /></button>
  </div>;
}

function canCompareStatement(transaction:Transaction,account:ImportAccount|undefined,statement:Draft):account is ImportAccount{
  return transaction.source==='alert'&&Boolean(account)&&statement.phase===null;
}

function confirmPreviewSwitch(needsConfirm:boolean,t:ReturnType<typeof useWebLanguage>['t']){
  return !needsConfirm||window.confirm(t('Clear the current statement preview and switch accounts?'));
}

function comparisonAction({transaction,account,statement,onSwitch,focusPicker,t}:{
  transaction:Transaction;
  account:ImportAccount|undefined;
  statement:Draft;
  onSwitch():void;
  focusPicker():void;
  t:ReturnType<typeof useWebLanguage>['t'];
}){
  if(!canCompareStatement(transaction,account,statement))return;
  const changed=account.id!==statement.account?.id;
  const clearsPreview=changed&&Boolean(statement.preview);
  return (closeDetail:()=>boolean)=>{
    if(!confirmPreviewSwitch(clearsPreview,t)||!closeDetail())return;
    if(changed){statement.select(account.id);onSwitch();}
    focusPicker();
  };
}

export function ImportsView({ statement,accounts, reviewTransactions, api, notice, onChanged, onImport, onClearNotice }: {
  accounts: ImportAccount[];
  reviewTransactions: Transaction[];
  api: LedgerApi;
  notice: string | null;
  onChanged(): Promise<void>;
  statement:Draft;
  onImport(preview:StatementPreview):Promise<boolean>;
  onClearNotice(): void;
}) {
  const { t } = useWebLanguage();
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const {preview,account,phase}=statement;
  const destination=accounts.find(item=>item.id===account?.id);
  const statementInput = useRef<HTMLInputElement>(null);
  const reviewAccount = accounts.find((item) => item.id === selectedTransaction?.accountId);

  const focusPicker=()=>statementInput.current?.focus();

  return <div className="statement-desk">
    <h1 className="compact-page-title">{t("Import & review")}</h1>
    <ImportNotice notice={notice} complete={!preview} onDismiss={onClearNotice}/>
    <div className="review-desk">
      <StatementPicker statement={statement} accounts={accounts} statementInput={statementInput} onClearNotice={onClearNotice}/>
      {preview&&destination&&<ImportPreviewPanel preview={preview} destination={destination} saving={phase==='saving'}
        onClear={()=>{statement.clear();onClearNotice();focusPicker();}}
        onCommit={()=>void statement.commit(onImport)}/>}
      <LedgerReview transactions={reviewTransactions} onOpen={setSelectedTransaction} api={api} onChanged={onChanged}/>
    </div>
    {selectedTransaction ? <TransactionDetail transaction={selectedTransaction} account={reviewAccount} api={api} onChanged={onChanged} onClose={() => setSelectedTransaction(null)}
      onCompareStatement={comparisonAction({transaction:selectedTransaction,account:reviewAccount,statement,onSwitch:onClearNotice,focusPicker,t})} /> : null}
  </div>;
}
