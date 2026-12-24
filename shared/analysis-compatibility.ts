// Earlier Workers always analyzed Envelope, even while Tracking was selected.
export function requireBudgetPreview(mode: string, {budgetRevision = -1}: {budgetRevision?: number}) {
  if (mode !== 'budget') return;
  if (!Number.isSafeInteger(budgetRevision) || budgetRevision < 0) {
    throw new Error('Budget analysis needs an updated server. Your plan is still available in Budget.');
  }
}

/** Whether an analysis may be sent without asking. Payments need the whole consent, totals only the older yes to this company. */
export function mayAnalyze({sharingConfirmed,detailsAllowed}:{sharingConfirmed:boolean;detailsAllowed?:boolean},detail:boolean){
  return sharingConfirmed&&(!detail||Boolean(detailsAllowed));
}
