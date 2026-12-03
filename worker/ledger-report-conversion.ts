import type { CurrencyCode } from '../src/domain/currencies';
import type { D1Database } from './db-types';
import { convertMinorUnits, type ValidatedFxRates } from './fx-rates';
import { loadReportSnapshot } from './ledger-report-snapshots';
import type {
  LedgerReportChineseBankBand,
  LedgerReportConvertedDailyTotal,
  LedgerReportConvertedTotals,
  LedgerReportDependencies,
  LedgerReportFx,
} from './ledger-reports';

export interface ConversionRow {
  date: string;
  lock_date: string;
  amount_minor: number;
  currency: string;
  kind: 'expense' | 'refund' | 'fee';
  status: 'confirmed' | 'provisional';
  institution: string;
}

type SnapshotMap = ReadonlyMap<ConversionRow['lock_date'], ValidatedFxRates | null>;

const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_INTEGER_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

function integerValue(value: unknown, label: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  throw new RangeError(`${label} is not a valid integer.`);
}

function safeNumberFromBigInt(value: bigint, label: string) {
  if (value > MAX_SAFE_INTEGER_BIGINT || value < MIN_SAFE_INTEGER_BIGINT) {
    throw new RangeError(`${label} is outside the safe integer range.`);
  }
  return Number(value);
}

export function safeInteger(value: unknown, label: string) {
  return safeNumberFromBigInt(integerValue(value, label), label);
}

async function lookupSnapshots(
  db: D1Database,
  rows: ConversionRow[],
  currency: CurrencyCode,
  dependencies: LedgerReportDependencies,
) {
  const lockDates = [...new Set(rows.map((row) => row.lock_date))].sort();
  const providerDates = new Set(rows.filter((row) => row.currency !== currency).map((row) => row.lock_date));
  const snapshots = new Map<ConversionRow['lock_date'], ValidatedFxRates | null>();
  for (const date of lockDates) {
    snapshots.set(date, providerDates.has(date) ? await loadReportSnapshot(db, { requestedDate: date, dependencies }) : null);
  }
  return snapshots;
}

function convertRow(row: ConversionRow, currency: CurrencyCode, snapshot: ValidatedFxRates | null) {
  if (row.currency !== currency && !snapshot) return null;
  const amount = Math.abs(safeInteger(row.amount_minor, 'Transaction amount'));
  return convertMinorUnits({
    amountMinorUnits: row.kind === 'refund' ? -amount : amount,
    sourceCurrency: row.currency,
    targetCurrency: currency,
    rates: snapshot ?? undefined,
  });
}

function isEligibleChineseBankRow(row: ConversionRow) {
  if (row.currency === 'CNY') return false;
  const institution = row.institution.normalize('NFKC').toLocaleLowerCase('en-US');
  return ['bank of china', 'boc', '中国银行', '中國銀行'].some((name) => institution.includes(name));
}

function roundBasisPoints(value: bigint, basisPoints: bigint) {
  const numerator = (value < 0n ? -value : value) * basisPoints;
  const denominator = 10_000n;
  const rounded = numerator / denominator + (numerator % denominator * 2n >= denominator ? 1n : 0n);
  return value < 0n ? -rounded : rounded;
}

function chineseBankBand(base: bigint, currency: CurrencyCode): LedgerReportChineseBankBand {
  const basisPoints = 150;
  const firstBound = roundBasisPoints(base, 10_000n - BigInt(basisPoints));
  const secondBound = roundBasisPoints(base, 10_000n + BigInt(basisPoints));
  return {
    eligible: true,
    currency,
    baseMinorUnits: safeNumberFromBigInt(base, 'BOC base total'),
    lowerMinorUnits: safeNumberFromBigInt(firstBound < secondBound ? firstBound : secondBound, 'BOC lower bound'),
    upperMinorUnits: safeNumberFromBigInt(firstBound > secondBound ? firstBound : secondBound, 'BOC upper bound'),
    percentageBasisPoints: basisPoints,
  };
}

interface SpendingTotals {
  confirmedMinorUnits: bigint;
  provisionalMinorUnits: bigint;
}

function amounts(): SpendingTotals {
  return { confirmedMinorUnits: 0n, provisionalMinorUnits: 0n };
}

function aggregate(rows: ConversionRow[], currency: CurrencyCode, snapshots: SnapshotMap) {
  const totals = { ...amounts(), confirmedCount: 0n, provisionalCount: 0n };
  const daily = new Map<ConversionRow['date'], SpendingTotals>();
  const unavailable = new Set<CurrencyCode>();
  let bocBase: bigint | null = null;
  let bocIncomplete = false;

  for (const row of rows) {
    const converted = convertRow(row, currency, snapshots.get(row.lock_date) ?? null);
    const eligibleBoc = isEligibleChineseBankRow(row);
    if (converted === null) {
      unavailable.add(row.currency);
      bocIncomplete ||= eligibleBoc;
      continue;
    }

    const minorUnits = BigInt(converted);
    const day = daily.get(row.date) ?? amounts();
    if (row.status === 'confirmed') {
      totals.confirmedMinorUnits += minorUnits;
      totals.confirmedCount += 1n;
      day.confirmedMinorUnits += minorUnits;
    } else {
      totals.provisionalMinorUnits += minorUnits;
      totals.provisionalCount += 1n;
      day.provisionalMinorUnits += minorUnits;
    }
    daily.set(row.date, day);
    if (eligibleBoc) bocBase = (bocBase ?? 0n) + minorUnits;
  }

  return { totals, daily, unavailable, bocBase: bocIncomplete ? null : bocBase };
}

function observedDateRange(snapshots: SnapshotMap): LedgerReportFx['observedDateRange'] {
  const observedDates = [...new Set([...snapshots.values()]
    .filter((snapshot) => snapshot !== null)
    .map((snapshot) => snapshot.effectiveDate))].sort();
  return { earliest: observedDates[0] ?? null, latest: observedDates.at(-1) ?? null };
}

export async function convertReportRows(
  db: D1Database,
  rows: ConversionRow[],
  currency: CurrencyCode,
  dependencies: LedgerReportDependencies,
): Promise<{
  convertedTotals: LedgerReportConvertedTotals;
  convertedDailyTotals: LedgerReportConvertedDailyTotal[];
  fx: LedgerReportFx;
}> {
  const snapshots = await lookupSnapshots(db, rows, currency, dependencies);
  const { totals, daily, unavailable, bocBase } = aggregate(rows, currency, snapshots);
  const bankBand = bocBase === null ? null : chineseBankBand(bocBase, currency);
  return {
    convertedTotals: {
      confirmedMinorUnits: safeNumberFromBigInt(totals.confirmedMinorUnits, 'Converted confirmed total'),
      provisionalMinorUnits: safeNumberFromBigInt(totals.provisionalMinorUnits, 'Converted provisional total'),
      confirmedCount: safeNumberFromBigInt(totals.confirmedCount, 'Converted confirmed count'),
      provisionalCount: safeNumberFromBigInt(totals.provisionalCount, 'Converted provisional count'),
    },
    convertedDailyTotals: [...daily.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([date, day]) => ({
      date,
      confirmedMinorUnits: safeNumberFromBigInt(day.confirmedMinorUnits, 'Converted daily confirmed total'),
      provisionalMinorUnits: safeNumberFromBigInt(day.provisionalMinorUnits, 'Converted daily provisional total'),
    })),
    fx: {
      provider: 'frankfurter',
      complete: unavailable.size === 0,
      unavailableSourceCurrencies: [...unavailable].sort(),
      lockedDateCount: snapshots.size,
      observedDateRange: observedDateRange(snapshots),
      chineseBankBand: bankBand,
    },
  };
}
