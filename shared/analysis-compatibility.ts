// Earlier Workers always analyzed Envelope, even while Tracking was selected.
export function requireBudgetPreview(mode: string, {budgetRevision}: {budgetRevision?: number}) {
  if (mode === 'budget' && (budgetRevision === undefined || !Number.isSafeInteger(budgetRevision) || budgetRevision < 0)) {
    throw new Error('Budget analysis needs an updated server. Your plan is still available in Budget.');
  }
}
