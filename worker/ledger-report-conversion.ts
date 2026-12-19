import type { CurrencyCode } from '../src/domain/currencies';
import type { ReportEvidenceRow } from '../shared/report-evidence';
import type { D1Database } from './db-types';
import { convertMinorUnits } from './fx-rates';
import { loadReportSnapshot, type ReportSnapshot } from './ledger-report-snapshots';
import type {
  LedgerReportChineseBankBand,
  LedgerReportConvertedDailyTotal,
  LedgerReportConvertedTotals,
  LedgerReportDependencies,
  LedgerReportFx,
} from './ledger-reports';

export interface SummaryRow extends Pick<ReportEvidenceRow, 'date' | 'currency' | 'kind' | 'status' | 'sourceMinorUnits'> {
  lock_date: string;
  institution: string;
}

export type ConversionRow = SummaryRow & Pick<ReportEvidenceRow,
  'id' | 'accountId' | 'revision' | 'annotationRevision' | 'category' | 'merchant' | 'source'>;

type SnapshotMap = ReadonlyMap<string, ReportSnapshot | null>;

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
  rows: SummaryRow[],
  currency: CurrencyCode,
  dependencies: LedgerReportDependencies,
) {
  const lockDates = [...new Set(rows.map((row) => row.lock_date))].sort();
  const providerDates = new Set(rows.filter((row) => row.currency !== currency).map((row) => row.lock_date));
  const snapshots = new Map<string, ReportSnapshot | null>();
  for (const date of lockDates) {
    snapshots.set(date, providerDates.has(date) ? await loadReportSnapshot(db, { requestedDate: date, dependencies }) : null);
  }
  return snapshots;
}

function spendingAmount(row: SummaryRow) {
  const amount = Math.abs(safeInteger(row.sourceMinorUnits, 'Transaction amount'));
  return row.kind === 'refund' ? -amount : amount;
}

function sourceEvidence({ institution, lock_date, ...row }: ConversionRow, spendingMinorUnits: number) {
  return {
    ...row, requestedDate: lock_date,
    revision: safeInteger(row.revision, 'Transaction revision'),
    annotationRevision: safeInteger(row.annotationRevision, 'Annotation revision'),
    spendingMinorUnits,
    convertedMinorUnits: null, effectiveDate: null, snapshotDigest: null,
  };
}

export function originalEvidence(row: ConversionRow): ReportEvidenceRow {
  return Object.freeze({ ...sourceEvidence(row, spendingAmount(row)), reason: 'original' });
}

function convertRow(row: SummaryRow | ConversionRow, currency: CurrencyCode, snapshots: SnapshotMap, evidence: ReportEvidenceRow[]) {
  const spending = spendingAmount(row);
  const snapshot = row.currency === currency ? null : snapshots.get(row.lock_date);
  const convertedMinorUnits = convertMinorUnits({
    amountMinorUnits: spending, sourceCurrency: row.currency, targetCurrency: currency, rates: snapshot ?? undefined,
  });
  if ('id' in row) {
    const reason = snapshot ? (convertedMinorUnits === null ? 'rate_unavailable' : 'converted')
      : (row.currency === currency ? 'identity' : 'snapshot_unavailable');
    evidence.push(Object.freeze({
      ...sourceEvidence(row, spending), convertedMinorUnits, reason,
      effectiveDate: snapshot?.effectiveDate ?? null, snapshotDigest: snapshot?.contentDigest ?? null,
    }));
  }
  return convertedMinorUnits;
}

function isEligibleChineseBankRow(row: SummaryRow) {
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

function aggregate(rows: (SummaryRow | ConversionRow)[], currency: CurrencyCode, snapshots: SnapshotMap) {
  const totals = { ...amounts(), confirmedCount: 0n, provisionalCount: 0n };
  const daily = new Map<ConversionRow['date'], SpendingTotals>();
  const unavailable = new Set<CurrencyCode>();
  const evidence: ReportEvidenceRow[] = [];
  let bocBase: bigint | null = null;
  let bocIncomplete = false;

  for (const row of rows) {
    const converted = convertRow(row, currency, snapshots, evidence);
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

  return { totals, daily, unavailable, bocBase: bocIncomplete ? null : bocBase, rows: Object.freeze(evidence) };
}

function observedDateRange(snapshots: SnapshotMap): LedgerReportFx['observedDateRange'] {
  const observedDates = [...new Set([...snapshots.values()]
    .filter((snapshot) => snapshot !== null)
    .map((snapshot) => snapshot.effectiveDate))].sort();
  return { earliest: observedDates[0] ?? null, latest: observedDates.at(-1) ?? null };
}

export async function convertReportRows(
  db: D1Database,
  rows: (SummaryRow | ConversionRow)[],
  currency: CurrencyCode,
  dependencies: LedgerReportDependencies,
): Promise<{
  rows: readonly ReportEvidenceRow[];
  convertedTotals: LedgerReportConvertedTotals;
  convertedDailyTotals: LedgerReportConvertedDailyTotal[];
  fx: LedgerReportFx;
}> {
  const snapshots = await lookupSnapshots(db, rows, currency, dependencies);
  const { totals, daily, unavailable, bocBase, rows: evidence } = aggregate(rows, currency, snapshots);
  const bankBand = bocBase === null ? null : chineseBankBand(bocBase, currency);
  return {
    rows: evidence,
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
