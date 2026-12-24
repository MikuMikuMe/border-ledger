import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { getCurrencyMeta, listCurrencyMeta, type CurrencyCode } from './domain/currencies';
import { classifyConversion, fetchPublicRates, parseAmountText, unitRateText, type AmountParse, type LandingRatesWarm, type PublicRates } from './public-fx';
import { useWebLanguage } from './i18n/web-language';
import { useWebFormats } from './i18n/web-formats';

type FxStatus = 'idle' | 'loading' | 'ready' | 'error';
type FxQuote = { date: string; rate: string };

const EXAMPLE_PRESETS = [
  { key: 'tokyo', amount: '1500', from: 'JPY' as CurrencyCode, to: 'EUR' as CurrencyCode },
  { key: 'london', amount: '24', from: 'GBP' as CurrencyCode, to: 'USD' as CurrencyCode },
] as const;

function currencyDisplayName(code: CurrencyCode, locale: string) {
  try {
    return new Intl.DisplayNames([locale], { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

// EUR is the provider base: its identity rate needs no dated observation, so
// no arbitrary date is invented for it. Other currencies use their own row.
function fxEntryFor(rates: PublicRates, code: CurrencyCode): FxQuote | null {
  if (code === 'EUR') return { date: '', rate: '1' };
  return rates.byQuote.get(code) ?? null;
}

function FxCurrencySelect({
  label,
  code,
  locale,
  onChange,
}: {
  label: string;
  code: CurrencyCode;
  locale: string;
  onChange: (code: CurrencyCode) => void;
}) {
  const names = useMemo(
    () => new Map(listCurrencyMeta().map((meta) => [meta.code, currencyDisplayName(meta.code, locale)])),
    [locale],
  );
  return (
    <label className="landing-fx-field">
      <span>{label}</span>
      <select aria-label={label} value={code} onChange={(event) => onChange(event.target.value as CurrencyCode)}>
        {listCurrencyMeta().map((meta) => (
          <option key={meta.code} value={meta.code}>{meta.code} · {names.get(meta.code)}</option>
        ))}
      </select>
    </label>
  );
}

function FxRetry({ onRetry }: { onRetry: () => void }) {
  const { t } = useWebLanguage();
  return (
    <button type="button" className="text-button" onClick={onRetry}>{t('Retry')}</button>
  );
}

function FxDates({ from, to, fromEntry, toEntry }: {
  from: CurrencyCode;
  to: CurrencyCode;
  fromEntry: FxQuote;
  toEntry: FxQuote;
}) {
  const { t } = useWebLanguage();
  const { formatDate } = useWebFormats();
  const dateText = (date: string) => formatDate(date, { month: 'short', day: 'numeric', year: 'numeric' });
  const dated = [
    fromEntry.date ? `${from} ${dateText(fromEntry.date)}` : null,
    toEntry.date ? `${to} ${dateText(toEntry.date)}` : null,
  ].filter(Boolean);
  if (dated.length === 0) return null;
  if (dated.length === 2 && fromEntry.date === toEntry.date) {
    return <p className="landing-fx-dates">{t('Frankfurter daily rates · {date}', { date: dateText(fromEntry.date) })}</p>;
  }
  return (
    <p className="landing-fx-dates">
      {t('Frankfurter daily rates · {entries}', { entries: dated.join(' · ') })}
    </p>
  );
}

type PlainAmount = (minor: number, code: CurrencyCode) => string;

function amountErrorMessage(amount: Exclude<AmountParse, { ok: true }>, from: CurrencyCode, t: ReturnType<typeof useWebLanguage>['t']) {
  return amount.reason === 'overflow'
    ? t('Amount is too large to convert.')
    : t('Enter a valid amount for {currency}.', { currency: from });
}

function SameCurrencyResult({ minor, from, plainAmount }: { minor: number; from: CurrencyCode; plainAmount: PlainAmount }) {
  const { t } = useWebLanguage();
  return (
    <>
      <p className="landing-fx-converted">
        {plainAmount(minor, from)}
        {' = '}
        {plainAmount(minor, from)}
      </p>
      <p className="landing-fx-unit">{t('Same currency — no conversion needed.')}</p>
    </>
  );
}

function ConvertedResult({
  rates,
  minor,
  from,
  to,
  plainAmount,
  onRetry,
}: {
  rates: PublicRates;
  minor: number;
  from: CurrencyCode;
  to: CurrencyCode;
  plainAmount: PlainAmount;
  onRetry: () => void;
}) {
  const { t } = useWebLanguage();
  const fromEntry = fxEntryFor(rates, from);
  const toEntry = fxEntryFor(rates, to);
  const outcome = classifyConversion(minor, from, to, rates);
  if (outcome.kind === 'overflow') {
    return <p className="landing-fx-error" role="alert">{t('Converted amount is too large to show.')}</p>;
  }
  const missingEntry = !fromEntry || !toEntry;
  if (outcome.kind === 'missing-rate' || missingEntry) {
    return <p>{t('Rates unavailable for this pair.')} <FxRetry onRetry={onRetry} /></p>;
  }
  const converted = outcome.minor;
  const unit = unitRateText(from, to, rates);
  return (
    <>
      <p className="landing-fx-converted">
        {plainAmount(minor, from)}
        {' = '}
        {plainAmount(converted, to)}
      </p>
      {unit ? <p className="landing-fx-unit">{t('1 {from} ≈ {rate} {to}', { from, rate: unit, to })}</p> : null}
      <FxDates from={from} to={to} fromEntry={fromEntry!} toEntry={toEntry!} />
    </>
  );
}

function FxResultBody({
  rates,
  amount,
  from,
  to,
  onRetry,
}: {
  rates: PublicRates;
  amount: AmountParse;
  from: CurrencyCode;
  to: CurrencyCode;
  onRetry: () => void;
}) {
  const { t } = useWebLanguage();
  const { formatMoney } = useWebFormats();
  const plainAmount: PlainAmount = (minor, code) => `${formatMoney(minor, code, { style: 'decimal', signDisplay: 'auto' })} ${code}`;
  if (!amount.ok) {
    return <p className="landing-fx-error" role="alert">{amountErrorMessage(amount, from, t)}</p>;
  }
  if (from === to) {
    return <SameCurrencyResult minor={amount.minor} from={from} plainAmount={plainAmount} />;
  }
  return <ConvertedResult rates={rates} minor={amount.minor} from={from} to={to} plainAmount={plainAmount} onRetry={onRetry} />;
}

function FxResult({
  status,
  rates,
  amount,
  from,
  to,
  onRetry,
}: {
  status: FxStatus;
  rates: PublicRates | null;
  amount: AmountParse;
  from: CurrencyCode;
  to: CurrencyCode;
  onRetry: () => void;
}) {
  const { t } = useWebLanguage();
  const { formatMoney } = useWebFormats();
  // Validation and identity are local and answerable before any network
  // state: never make the user wait for (or retry) a fetch to learn them.
  if (!amount.ok) {
    return <p className="landing-fx-error" role="alert">{amountErrorMessage(amount, from, t)}</p>;
  }
  if (from === to) {
    const plainAmount: PlainAmount = (minor, code) => `${formatMoney(minor, code, { style: 'decimal', signDisplay: 'auto' })} ${code}`;
    return <SameCurrencyResult minor={amount.minor} from={from} plainAmount={plainAmount} />;
  }
  if (status === 'idle' || status === 'loading') return <p>{t('Loading latest rates…')}</p>;
  if (status === 'error' || !rates) {
    return (
      <p>
        {t('Rates unavailable right now.')}
        {' '}
        <FxRetry onRetry={onRetry} />
      </p>
    );
  }
  return <FxResultBody rates={rates} amount={amount} from={from} to={to} onRetry={onRetry} />;
}

function initialRateState(warm: LandingRatesWarm | undefined): { rates: PublicRates | null; status: FxStatus } {
  if (warm?.peek()) return { rates: warm.peek() ?? null, status: 'ready' };
  return { rates: null, status: warm ? 'loading' : 'idle' };
}

// Takes the per-mount warm request on first mount; a retry always fetches directly.
function loadLandingRates(
  warm: LandingRatesWarm | undefined,
  attempt: number,
  update: (rates: PublicRates | null, status: FxStatus) => void,
) {
  if (attempt === 0 && warm) {
    const request = warm.take() ?? warm.start();
    void request.then(
      (parsed) => update(parsed, 'ready'),
      () => update(null, 'error'),
    );
    return () => {};
  }
  const controller = new AbortController();
  update(null, 'loading');
  fetchPublicRates(fetch, controller.signal)
    .then((parsed) => { if (!controller.signal.aborted) update(parsed, 'ready'); })
    .catch(() => { if (!controller.signal.aborted) update(null, 'error'); });
  return () => controller.abort();
}

function useLandingRates(warm: LandingRatesWarm | undefined) {
  const [state, setState] = useState(() => initialRateState(warm));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const update = (rates: PublicRates | null, status: FxStatus) => {
      if (live) setState({ rates, status });
    };
    const cancel = loadLandingRates(warm, attempt, update);
    return () => { live = false; cancel(); };
  }, [attempt, warm]);
  const retry = useCallback(() => { setState({ rates: null, status: 'idle' }); setAttempt((value) => value + 1); }, []);
  return { ...state, retry };
}

type FxInputs = {
  sampleTotals: Record<string, number>;
  sampleFrom: CurrencyCode;
  sampleTo: CurrencyCode;
};

function useFxInputs({ sampleTotals, sampleFrom, sampleTo }: FxInputs) {
  const [amountText, setAmountText] = useState('100');
  const [from, setFrom] = useState<CurrencyCode>('CAD');
  const [to, setTo] = useState<CurrencyCode>('USD');
  const applySample = (code: CurrencyCode) => {
    const minor = sampleTotals[code];
    if (minor === undefined) return;
    const digits = getCurrencyMeta(code)?.minorUnitDigits ?? 2;
    setFrom(code);
    setTo(code === sampleFrom ? sampleTo : sampleFrom);
    setAmountText((minor / 10 ** digits).toFixed(digits));
  };
  const applyExample = (preset: (typeof EXAMPLE_PRESETS)[number]) => {
    setAmountText(preset.amount);
    setFrom(preset.from);
    setTo(preset.to);
  };
  const swap = useCallback(() => { setFrom(to); setTo(from); }, [from, to]);
  return { amountText, setAmountText, from, setFrom, to, setTo, applySample, applyExample, swap };
}

export function LandingCurrencyExplorer({
  sampleTotals,
  sampleFrom,
  sampleTo,
  warm,
}: FxInputs & {
  warm?: LandingRatesWarm;
}) {
  const { t } = useWebLanguage();
  const { locale } = useWebFormats();
  const { amountText, setAmountText, from, setFrom, to, setTo, applySample, applyExample, swap } = useFxInputs({ sampleTotals, sampleFrom, sampleTo });
  const { rates, status, retry } = useLandingRates(warm);
  const amount = parseAmountText(amountText, from);
  const amountInvalid = !amount.ok;
  return (
    <section className="landing-fx" aria-labelledby="landing-fx-title">
      <h2 id="landing-fx-title">{t('Currency explorer')}</h2>
      <p className="landing-fx-intro">{t('Latest Frankfurter daily rates. Nothing you type leaves this page — the rates request carries no amount.')}</p>
      <form className="landing-fx-form" onSubmit={(event) => event.preventDefault()}>
        <div className="landing-fx-grid">
          <div className="landing-fx-controls">
            <div className="landing-fx-row">
              <label className="landing-fx-field">
                <span>{t('Amount')}</span>
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  value={amountText}
                  aria-invalid={amountInvalid || undefined}
                  aria-describedby="landing-fx-result"
                  onChange={(event) => setAmountText(event.target.value)}
                />
              </label>
              <FxCurrencySelect label={t('From currency')} code={from} locale={locale} onChange={setFrom} />
              <button type="button" className="landing-fx-swap icon-button" onClick={swap} aria-label={t('Swap currencies')}>
                <ArrowLeftRight size={18} aria-hidden="true" />
              </button>
              <FxCurrencySelect label={t('To currency')} code={to} locale={locale} onChange={setTo} />
            </div>
            <div className="landing-fx-presets" role="group" aria-label={t('Sample totals')}>
              <span>{t('Try the sample total')}</span>
              {(['CAD', 'CNY'] as const).map((code) => (
                <button key={code} type="button" className="landing-fx-preset" onClick={() => applySample(code)}>
                  {t('{currency} sample total', { currency: code })}
                </button>
              ))}
            </div>
            <div className="landing-fx-presets" role="group" aria-label={t('Examples')}>
              <span>{t('Try an example')}</span>
              {EXAMPLE_PRESETS.map((preset) => (
                <button key={preset.key} type="button" className="landing-fx-preset" onClick={() => applyExample(preset)}>
                  {t(preset.key === 'tokyo' ? 'Tokyo lunch' : 'London rail')}
                </button>
              ))}
            </div>
          </div>
          <div className="landing-fx-output">
            <div id="landing-fx-result" className="landing-fx-result" role="status" aria-live="polite">
              <FxResult status={status} rates={rates} amount={amount} from={from} to={to} onRetry={retry} />
            </div>
            <p className="landing-fx-note">
              {t('For orientation only — not a trading rate.')}
              {' '}
              <a href="https://frankfurter.dev/" target="_blank" rel="noreferrer">{t('About these rates')}</a>
            </p>
          </div>
        </div>
      </form>
    </section>
  );
}
