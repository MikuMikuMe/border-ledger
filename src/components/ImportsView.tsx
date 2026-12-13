import { systemMessage, translatePlural } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import { ArrowUpRight, UploadCloud, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { LedgerApi } from '../domain/api';
import { parseStatementCsv } from '../domain/imports';
import type { Account, Transaction } from '../domain/types';
import { LedgerReview } from './TransactionRecords';
import { TransactionDetail } from './TransactionDetail';
import { TransactionTable } from './TransactionTable';

async function sha256File(file: File) {
  if (!crypto.subtle) throw new Error('The statement could not be identified safely.');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

type ImportPreview = ReturnType<typeof parseStatementCsv> & { filename: string; fileSha256: string | null };

function statementIssue(t: ReturnType<typeof useWebLanguage>['t'], error: string) {
  const row = /^Row (\d+): (.+)$/.exec(error);
  return row ? t('Row {row}: {reason}', { row: row[1], reason: systemMessage(t, row[2]) }) : systemMessage(t, error);
}

function ImportPreviewPanel({ preview, saving, onClear, onCommit }: { preview: ImportPreview; saving: boolean; onClear: () => void; onCommit: () => void }) {
  const { t, language } = useWebLanguage();
  const rowCount = preview.transactions.length;
  const issueCount = preview.errors.length;
  return <section className="panel table-panel statement-preview" aria-labelledby="statement-preview-title">
    <div className="table-heading">
      <div className="section-heading">
        <h2 id="statement-preview-title">{t("Statement preview")}</h2>
        <button type="button" className="quiet-button" disabled={saving} onClick={onClear}>{t("Clear preview")} <X size={14} /></button>
      </div>
      <p className="statement-filename">{preview.filename}</p>
      <p role="status">
        {issueCount ? [
          translatePlural(language, { one: '{count} valid row', other: '{count} valid rows' }, rowCount),
          translatePlural(language, { one: '{count} issue to fix', other: '{count} issues to fix' }, issueCount),
        ].join(' · ') : translatePlural(language, { one: '{count} row ready', other: '{count} rows ready' }, rowCount)}
      </p>
      {issueCount ? <div className="statement-issues">
        <p>{t("Correct the CSV and choose it again.")}</p>
        <ul>{preview.errors.map((error) => <li key={error}>{statementIssue(t, error)}</li>)}</ul>
      </div> : rowCount ? <button type="button" className="primary-button" onClick={onCommit} disabled={saving}>
        {saving ? t("Saving…") : translatePlural(language, { one: 'Commit {count} row', other: 'Commit {count} rows' }, rowCount)} <ArrowUpRight size={15} />
      </button> : <p>{t("The CSV has no transactions. Choose a statement with data rows.")}</p>}
    </div>
    {rowCount ? <TransactionTable transactions={preview.transactions} compact /> : null}
  </section>;
}

export function ImportsView({ accounts, reviewTransactions, api, notice, onChanged, onImport, onClearNotice }: {
  accounts: Pick<Account, 'id' | 'name' | 'institution' | 'currency'>[];
  reviewTransactions: Transaction[];
  api: LedgerApi;
  notice: string | null;
  onChanged(): Promise<void>;
  onImport(transactions: Transaction[], errors: string[], fileSha256: string | null, filename: string): Promise<boolean>;
  onClearNotice(): void;
}) {
  const { t } = useWebLanguage();
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [phase, setPhase] = useState<'reading' | 'saving' | null>(null);
  const statementInput = useRef<HTMLInputElement>(null);
  const account = accounts.find((item) => item.id === selectedAccount) ?? accounts[0];
  const fileInputDisabled = !account || phase !== null;
  const reviewAccount = accounts.find((item) => item.id === selectedTransaction?.accountId);

  const compareStatement = (accountId: string, closeDetail: () => boolean) => {
    const switchAccount = accountId !== account?.id;
    const clearsPreview = switchAccount && preview;
    if (clearsPreview && !window.confirm(t('Clear the current statement preview and switch accounts?'))) return;
    if (!closeDetail()) return;
    if (switchAccount) {
      setSelectedAccount(accountId);
      setPreview(null);
      onClearNotice();
    }
    statementInput.current?.focus();
  };

  const loadFile = async (file: File) => {
    if (!account || phase) return;
    const filename = file.name || 'statement.csv';
    onClearNotice();
    setPreview(null);
    setPhase('reading');
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Statement files are limited to 10 MiB.');
      const fileSha256 = await sha256File(file);
      const result = parseStatementCsv(await file.text(), { accountId: account.id, source: 'statement', defaultCurrency: account.currency, fileSha256 });
      setPreview({ ...result, fileSha256, filename });
    } catch (error) {
      setPreview({ transactions: [], errors: [error instanceof Error ? error.message : 'Could not read the statement.'], filename, fileSha256: null });
    } finally {
      setPhase(null);
    }
  };

  const commitPreview = async () => {
    if (!preview || phase) return;
    setPhase('saving');
    try {
      if (await onImport(preview.transactions, preview.errors, preview.fileSha256, preview.filename)) setPreview(null);
    } finally {
      setPhase(null);
    }
  };

  return <>
    <h1 className="compact-page-title">{t("Import & review")}</h1>
    {notice ? <div className="notice-banner statement-notice" role="status"><span>{systemMessage(t, notice)}</span><button type="button" className="icon-button" onClick={onClearNotice} aria-label={t("Dismiss import notice")}><X size={16} /></button></div> : null}
    <div className="review-desk">
      <LedgerReview transactions={reviewTransactions} onOpen={setSelectedTransaction} />
      <section className="import-panel" id="statement-import" tabIndex={-1}>
        <h2>{t("Import a statement")}</h2>
        <label className="account-select">
          <span>{t("Import into")}</span>
          <select value={account?.id ?? ''} disabled={fileInputDisabled} onChange={(event) => { setSelectedAccount(event.target.value); setPreview(null); onClearNotice(); }}>
            {!account ? <option value="">{t("No accounts available")}</option> : null}
            {accounts.map((item) => <option key={item.id} value={item.id}>{item.institution} · {item.name} · {item.currency}</option>)}
          </select>
        </label>
        <label className={`dropzone${dragActive ? ' is-dragging' : ''}`}
          onDragOver={(event) => { event.preventDefault(); if (!fileInputDisabled) setDragActive(true); }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(event) => { event.preventDefault(); setDragActive(false); const file = event.dataTransfer.files[0]; if (file) void loadFile(file); }}
        >
          <input ref={statementInput} type="file" accept=".csv,text/csv" aria-label={t("Statement CSV")} aria-describedby="statement-format" disabled={fileInputDisabled}
            onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void loadFile(file); }} />
          <UploadCloud size={20} aria-hidden="true" />
          <strong>{t("Choose a statement CSV")}</strong>
          <span>{t("or drop it here")}</span>
        </label>
        <p id="statement-format" className="import-format">{t("UTF-8 CSV up to 10 MiB. Include Date, Description and Amount. Currency defaults to the selected account when the column is omitted.")}</p>
        {phase === 'reading' ? <p role="status">{t("Reading statement…")}</p> : null}
      </section>
    </div>
    {preview ? <ImportPreviewPanel preview={preview} saving={phase === 'saving'} onClear={() => { setPreview(null); onClearNotice(); }} onCommit={() => { void commitPreview(); }} /> : null}
    {selectedTransaction ? <TransactionDetail transaction={selectedTransaction} account={reviewAccount} api={api} onChanged={onChanged} onClose={() => setSelectedTransaction(null)}
      onCompareStatement={selectedTransaction.source === 'alert' && reviewAccount && phase === null ? (close) => compareStatement(reviewAccount.id, close) : undefined} /> : null}
  </>;
}
