import { ArrowLeft, CalendarDays, ChevronDown } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, type Dispatch, type FormEventHandler, type ReactNode, type SetStateAction } from 'react';
import { systemMessage } from '../../shared/i18n';
import { draftCopy, draftToday, typedAmount } from '../../shared/manual-draft';
import { getCurrencyMeta } from '../domain/currencies';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import { focusElement } from '../workspace-navigation';
import { DateField } from './DateField';
import type { AccountOption, Draft } from './RecurringPlans';
import type { RecurringPlan } from '../domain/recurring-plans';
import './manual-entry.css';
import './pulse-controls.css';

const amountZeroError = 'Enter an amount greater than zero.';
const frequencyLabel = { weekly: 'Weekly', biweekly: 'Every two weeks', monthly: 'Monthly', yearly: 'Yearly' } as const;
const frequencies = Object.keys(frequencyLabel) as (keyof typeof frequencyLabel)[];
type Patch = (changes: Partial<Draft>) => void;
type AccountCurrencies = { accountId: string; currency: string }[];

// Mirrors EntrySheet in ManualTransactions: jsdom has no showModal, so fall
// back to the open attribute instead of throwing.
function openSheet(node: HTMLDialogElement | null, closing: { current: boolean }) {
  if (!node) return;
  const opener = document.activeElement;
  if (typeof node.showModal === 'function') node.showModal();
  else node.setAttribute('open', '');
  node.querySelector<HTMLInputElement>('.draft-amount input')?.focus();
  return () => {
    node.close?.();
    if (!closing.current && opener instanceof HTMLElement) focusElement(opener);
  };
}

type DayText = { startDate: string; todayDate: string; todayLabel: string; dateLabel: string };
function planDayText({ startDate, todayDate, todayLabel, dateLabel }: DayText, formatDate: (value: string, options?: Intl.DateTimeFormatOptions) => string) {
  if (!startDate) return dateLabel;
  const formatted = formatDate(startDate, startDate.slice(0, 4) === todayDate.slice(0, 4) ? undefined : { year: 'numeric' });
  return startDate === todayDate ? `${todayLabel}, ${formatted}` : formatted;
}

function planCurrencies(draft: Draft, accounts: AccountOption[], accountCurrencies: AccountCurrencies) {
  const selected = accounts.find(account => account.id === draft.accountId);
  return [...new Set([draft.currency, selected?.currency, ...accountCurrencies.filter(item => item.accountId === draft.accountId).map(item => item.currency)].filter((code): code is string => Boolean(code)))];
}

function nextCurrency(draft: Draft, accounts: AccountOption[], accountCurrencies: AccountCurrencies, accountId: string) {
  const account = accounts.find(item => item.id === accountId);
  const codes = accountCurrencies.filter(item => item.accountId === accountId).map(item => item.currency);
  return codes.includes(draft.currency) ? draft.currency : (account?.currency ?? draft.currency);
}

function PlanSegment<V extends string>({ option, name, value, onChange }: { option: { value: V; label: string }; name: string; value: V; onChange(value: V): void }) {
  return <label key={option.value}><input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />{option.label}</label>;
}

function PlanSheet({ heading, onClose, children }: { heading: string; onClose(): boolean; children: ReactNode }) {
  const { t } = useWebLanguage();
  const dialog = useRef<HTMLDialogElement>(null), title = useId(), closing = useRef(false);
  useLayoutEffect(() => openSheet(dialog.current, closing), []);
  const requestClose = () => {
    if (!closing.current) closing.current = onClose();
    return closing.current;
  };
  return <dialog ref={dialog} className="pulse-sheet" aria-labelledby={title}
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      requestClose();
    }}
    onClose={event => {
      // A second Escape closes a dialog without asking. Follow it, or show the sheet again.
      if (event.target === event.currentTarget && !requestClose()) dialog.current?.showModal?.();
    }}
    onClick={event => {
      if (event.target === event.currentTarget) requestClose();
    }}>
    <header className="draft-heading">
      <button type="button" aria-label={t('Close')} onClick={requestClose}><ArrowLeft size={22} aria-hidden="true" /></button>
      <h2 id={title} className="pulse-section">{heading}</h2>
    </header>
    {children}
  </dialog>;
}

function PlanDay({ draft, today, patch }: { draft: Draft; today?: string; patch: Patch }) {
  const { t, language } = useWebLanguage();
  const { formatDate } = useWebFormats();
  const todayDate = today ?? draftToday();
  const day = planDayText({ startDate: draft.startDate, todayDate, todayLabel: draftCopy(language, 'today'), dateLabel: t('Date') }, formatDate);
  return <div className="draft-day">
    <span aria-hidden="true"><CalendarDays size={18} />{day}<ChevronDown size={18} /></span>
    <DateField label={t('First date')} required value={draft.startDate} onValueChange={value => patch({ startDate: value })} />
  </div>;
}

function PlanMoney({ draft, accounts, accountCurrencies, amountError, patch }: { draft: Draft; accounts: AccountOption[]; accountCurrencies: AccountCurrencies; amountError: boolean; patch: Patch }) {
  const { t } = useWebLanguage();
  const id = useId(), input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (amountError) input.current?.focus(); }, [amountError]);
  const currencies = planCurrencies(draft, accounts, accountCurrencies);
  const scale = getCurrencyMeta(draft.currency)?.minorUnitDigits;
  return <div className="draft-money">
    <label className="draft-amount"><span>{t('Amount')}</span><input autoFocus ref={input} placeholder={Number(0).toFixed(scale)} required inputMode="decimal" aria-invalid={amountError || undefined} aria-describedby={amountError ? id : undefined} value={draft.amount} onChange={event => patch({ amount: typedAmount(event.target.value, draft.currency) })} />{amountError && <span id={id} className="manual-field-error" role="alert">{t('Enter an amount greater than zero.')}</span>}</label>
    <label className="draft-currency"><span>{t('Currency')}</span><select value={draft.currency} onChange={event => patch({ currency: event.target.value })}>{currencies.map(code => <option key={code}>{code}</option>)}</select></label>
  </div>;
}

function PlanAccount({ draft, accounts, accountCurrencies, patch }: { draft: Draft; accounts: AccountOption[]; accountCurrencies: AccountCurrencies; patch: Patch }) {
  const { t } = useWebLanguage();
  const selected = accounts.find(account => account.id === draft.accountId);
  const changeAccount = (accountId: string) => patch({ accountId, currency: nextCurrency(draft, accounts, accountCurrencies, accountId) });
  return <label>{t('Account')}<span className="posting-account">
    <span aria-hidden="true">{selected?.name ?? t('Account unavailable')}<ChevronDown size={20} /></span>
    <select aria-label={t('Account')} required value={draft.accountId} onChange={event => changeAccount(event.target.value)}>
      {!selected && <option value="">{t('Account unavailable')}</option>}
      {accounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
    </select>
  </span></label>;
}

function PlanSegments<V extends string>({ legend, name, options, value, onChange }: { legend: string; name: string; options: { value: V; label: string }[]; value: V; onChange(value: V): void }) {
  return <fieldset className="plan-segments" aria-label={legend}><legend>{legend}</legend>
    {options.map(option => <PlanSegment key={option.value} option={option} name={name} value={value} onChange={onChange} />)}
  </fieldset>;
}

function PlanDetails({ draft, patch }: { draft: Draft; patch: Patch }) {
  const { t } = useWebLanguage();
  return <details className="draft-details" open>
    <summary>{t('Plan details')} <span>{draft.startDate} · {t(frequencyLabel[draft.frequency])}</span></summary>
    <div>
      <PlanSegments legend={t('Direction')} name="plan-direction" options={[{ value: 'expense', label: t('Expense') }, { value: 'income', label: t('Income') }]} value={draft.direction} onChange={direction => patch({ direction })} />
      <PlanSegments legend={t('Repeats')} name="plan-frequency" options={frequencies.map(value => ({ value, label: t(frequencyLabel[value]) }))} value={draft.frequency} onChange={frequency => patch({ frequency })} />
      <DateField label={t('End date (optional)')} min={draft.startDate || undefined} value={draft.endDate} onValueChange={value => patch({ endDate: value })} />
      <p>{t('Dates are estimates. A transaction matches the same account, currency, payee and amount within seven days.')}</p>
    </div>
  </details>;
}

export function RecurringPlanForm({ draft, setDraft, accounts, accountCurrencies, busy, editing = null, error = null, today, onSubmit, onCancel }: { onCancel(): void; draft: Draft; setDraft: Dispatch<SetStateAction<Draft | null>>; accounts: AccountOption[]; accountCurrencies: AccountCurrencies; busy: boolean; editing?: RecurringPlan | null; error?: string | null; today?: string; onSubmit: FormEventHandler<HTMLFormElement> }) {
  const { t, language } = useWebLanguage();
  const patch: Patch = changes => setDraft({ ...draft, ...changes });
  const amountError = error === amountZeroError;
  const requestClose = () => {
    if (busy) return false;
    onCancel();
    return true;
  };
  return <PlanSheet heading={editing ? t('Edit recurring plan') : t('Add plan')} onClose={requestClose}>
    <form className="manual-form is-draft recurring-plan-form" onSubmit={onSubmit}>
      <fieldset disabled={busy}>
        <PlanDay draft={draft} today={today} patch={patch} />
        <PlanMoney draft={draft} accounts={accounts} accountCurrencies={accountCurrencies} amountError={amountError} patch={patch} />
        <label>{t('Payee')}<input required maxLength={120} placeholder={draftCopy(language, 'who')} value={draft.merchant} onChange={event => patch({ merchant: event.target.value })} /></label>
        <PlanAccount draft={draft} accounts={accounts} accountCurrencies={accountCurrencies} patch={patch} />
        <PlanDetails draft={draft} patch={patch} />
      </fieldset>
      {error && !amountError && <p role="alert" className="manual-field-error">{systemMessage(t, error)}</p>}
      <div className="manual-actions">
        <button type="submit" className="primary-button" disabled={busy}>{t('Save plan')}</button>
        <button type="button" className="quiet-button" disabled={busy} onClick={requestClose}>{t('Cancel')}</button>
      </div>
    </form>
  </PlanSheet>;
}
