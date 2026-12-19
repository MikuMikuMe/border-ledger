import { insertFxSnapshotIfAbsent, readFxSnapshot, type D1Database, type FxRateSnapshotRow } from './db-types';
import { fetchFrankfurterSnapshot, isFxProviderError, parseFrankfurterRates, type ValidatedFxRates } from './fx-rates';
import type { LedgerReportDependencies } from './ledger-reports';

function hex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

export async function computeFxSnapshotDigest(effectiveDate: string, ratesJson: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${effectiveDate}\n${ratesJson}`));
  return hex(digest);
}

export class FxSnapshotIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FxSnapshotIntegrityError';
  }
}

function storedRateEntries(payload: unknown) {
  if (payload === null || typeof payload !== 'object') throw new Error('object required');
  if (Array.isArray(payload)) throw new Error('object required');
  const rates = Object.entries(payload);
  if (rates.length === 0) throw new Error('rates required');
  return rates;
}

function parseStoredRates(row: FxRateSnapshotRow) {
  const rates = storedRateEntries(JSON.parse(row.rates_json));
  const validated = parseFrankfurterRates(rates.map(([quote, rate]) => ({
    date: row.effective_date,
    base: 'EUR',
    quote,
    rate,
  })));
  if (validated.effectiveDate !== row.effective_date) throw new Error('effective date mismatch');
  return validated;
}

export interface ReportSnapshot extends ValidatedFxRates {
  contentDigest: string;
}

async function decodeStoredSnapshot(row: FxRateSnapshotRow): Promise<ReportSnapshot> {
  const expectedDigest = await computeFxSnapshotDigest(row.effective_date, row.rates_json);
  if (row.effective_date > row.requested_date || row.content_digest.toLowerCase() !== expectedDigest) {
    throw new FxSnapshotIntegrityError(`The FX snapshot for ${row.requested_date} failed integrity validation.`);
  }

  try {
    return { ...parseStoredRates(row), contentDigest: expectedDigest };
  } catch {
    throw new FxSnapshotIntegrityError(`The FX snapshot for ${row.requested_date} is malformed.`);
  }
}

interface SnapshotRequest {
  requestedDate: FxRateSnapshotRow['requested_date'];
  dependencies: LedgerReportDependencies;
}

async function loadFxSnapshot(
  db: D1Database,
  { requestedDate, dependencies }: SnapshotRequest,
): Promise<ReportSnapshot | null> {
  const existing = await readFxSnapshot(db, requestedDate);
  if (existing) return decodeStoredSnapshot(existing);

  const fetched = await fetchFrankfurterSnapshot(requestedDate, dependencies.fetcher ?? fetch);
  const ratesJson = JSON.stringify(fetched.rates);
  const row: FxRateSnapshotRow = {
    requested_date: requestedDate,
    effective_date: fetched.effectiveDate,
    provider: 'frankfurter',
    rates_json: ratesJson,
    content_digest: await computeFxSnapshotDigest(fetched.effectiveDate, ratesJson),
    fetched_at: (dependencies.now?.() ?? new Date()).toISOString(),
  };
  const inserted = await insertFxSnapshotIfAbsent(db, row);
  if (inserted) return decodeStoredSnapshot(row);
  const winner = await readFxSnapshot(db, requestedDate);
  return winner ? decodeStoredSnapshot(winner) : null;
}

export async function warmFxSnapshot(
  db: D1Database,
  requestedDate: string,
  dependencies: LedgerReportDependencies = {},
) {
  return loadFxSnapshot(db, { requestedDate, dependencies });
}

export async function loadReportSnapshot(db: D1Database, request: SnapshotRequest) {
  try {
    return await loadFxSnapshot(db, request);
  } catch (error) {
    if (!isFxProviderError(error)) throw error;
    return null;
  }
}
