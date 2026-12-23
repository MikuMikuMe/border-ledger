import type { ReportEvidenceRow, ReportScope } from '../../shared/report-evidence';

export const march = {
  from: '2026-03-01', to: '2026-03-09', ownerId: 'owner-a', ledgerId: 'ledger-0', accountIds: ['ledger-0-bank'],
  timeZone: 'America/Toronto', lens: 'confirmed', filters: { category: null, currency: null },
  transferPolicy: 'exclude', timeBasis: 'accounting_date', reportingCurrency: 'CAD', coverage: 'complete', revision: 'march',
} as const satisfies ReportScope;

export const february = { ...march, from: '2026-02-01', to: '2026-02-09', revision: 'february' };

export function purchase(id: string, amount: number, overrides: Partial<ReportEvidenceRow> = {}): ReportEvidenceRow {
  const date = overrides.date ?? '2026-03-08';
  return {
    id, date, revision: 2, annotationRevision: 1, accountId: 'ledger-0-bank', kind: amount < 0 ? 'refund' : 'expense',
    merchant: id, category: 'Travel', currency: 'CAD', sourceMinorUnits: -amount, spendingMinorUnits: amount,
    convertedMinorUnits: amount, status: 'confirmed', source: 'statement', requestedDate: date,
    snapshotDigest: null, effectiveDate: null, reason: 'identity', ...overrides,
  };
}

export const today = [
  purchase('rail', 18000), purchase('return', -1000, { date: march.to, merchant: 'rail' }),
  purchase('hotel', 2000, { category: 'Hotels' }), purchase('bar', 500, { category: 'Dining' }),
];
export const prior = [
  purchase('bus', 1000, { date: february.from }), purchase('cab', 5000, { category: 'Taxi', date: february.from }),
  purchase('room', 1500, { category: 'Hotels', date: february.to }),
];

export const unconverted = { ...march, reportingCurrency: null, coverage: 'original' } as const;
export const mixed = [...today, purchase('tea', 8800, { currency: 'CNY' })].map(row => ({ ...row, convertedMinorUnits: null, reason: 'original' as const }));

export function report(scope: ReportScope, rows: readonly ReportEvidenceRow[]) {
  const totals = (items: readonly ReportEvidenceRow[], converted: boolean) => {
    const amounts = items.filter(row => !converted || row.convertedMinorUnits !== null);
    const confirmed = amounts.filter(row => row.status === 'confirmed');
    const provisional = amounts.filter(row => row.status === 'provisional');
    const sum = (group: ReportEvidenceRow[]) => group.reduce((acc, row) =>
      acc + (converted ? row.convertedMinorUnits ?? 0 : row.spendingMinorUnits), 0);
    return {
      confirmedCount: confirmed.length, provisionalCount: provisional.length,
      confirmedMinorUnits: sum(confirmed), provisionalMinorUnits: sum(provisional),
    };
  };
  const currencyTotals = [...new Set(rows.map(row => row.currency))].map(currency => ({
    currency, ...totals(rows.filter(row => row.currency === currency), false),
  }));
  return {
    scope, rows, ledgerId: scope.ledgerId, from: scope.from, to: scope.to, timeZone: scope.timeZone, timeBasis: scope.timeBasis,
    includeProvisional: scope.lens === 'with_provisional', reportingCurrency: scope.reportingCurrency, currencyTotals,
    convertedTotals: scope.reportingCurrency ? totals(rows, true) : null,
  };
}
