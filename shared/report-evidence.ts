export interface ReportScope {
  readonly ownerId: string;
  readonly ledgerId: string;
  readonly accountIds: readonly string[];
  readonly from: string | null;
  readonly to: string | null;
  readonly timeZone: string;
  readonly timeBasis: 'accounting_date';
  readonly lens: 'confirmed' | 'with_provisional';
  readonly filters: Readonly<{ currency: string | null; category: string | null }>;
  readonly transferPolicy: 'exclude';
  readonly reportingCurrency: string | null;
  readonly coverage: 'original' | 'complete' | 'partial' | 'unavailable';
  readonly revision: string;
}

export interface ReportEvidenceRow {
  readonly id: string;
  readonly accountId: string;
  readonly revision: number;
  readonly annotationRevision: number;
  readonly date: string;
  readonly source: string;
  readonly merchant: string;
  readonly category: string;
  readonly kind: 'expense' | 'fee' | 'refund';
  readonly status: 'confirmed' | 'provisional';
  readonly currency: string;
  readonly sourceMinorUnits: number;
  readonly spendingMinorUnits: number;
  readonly convertedMinorUnits: number | null;
  /** The immutable FX lock date, falling back to the accounting date for legacy rows. */
  readonly requestedDate: string;
  readonly effectiveDate: string | null;
  readonly snapshotDigest: string | null;
  readonly reason: 'original' | 'identity' | 'converted' | 'snapshot_unavailable' | 'rate_unavailable';
}

const comparisonFields = [
  'ownerId', 'ledgerId', 'timeBasis', 'timeZone', 'lens', 'transferPolicy', 'reportingCurrency', 'coverage',
] as const;

function sameSelection(current: ReportScope, previous: ReportScope) {
  return comparisonFields.every(key => current[key] === previous[key])
    && current.filters.currency === previous.filters.currency && current.filters.category === previous.filters.category
    && current.accountIds.length === previous.accountIds.length
    && current.accountIds.every((id, i) => id === previous.accountIds[i]);
}

export function canCompareReportScopes(current: ReportScope, previous: ReportScope) {
  // Revisions describe one window. Different periods have different row sets.
  const samePeriod = current.from === previous.from && current.to === previous.to;
  if (samePeriod && current.revision !== previous.revision) return false;
  const covered = current.coverage === 'complete' || current.coverage === 'original';
  return covered && sameSelection(current, previous);
}

/** One shop can be written in different case or spacing. */
export const shopKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
