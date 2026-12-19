type Charge = {
  providerTransactionId: string;
  date: string;
  currency: string;
  amountMinor: number | string;
  status?: string;
  kind?: string;
};

// Both clients receive newest-first history, with amounts in signed minor units.
export function compareCharges<T extends Charge>(history: readonly T[]) {
  const charges = history.filter(row => row.status === 'posted' && (row.kind === 'expense' || row.kind === 'fee'));
  const current = charges[0];
  const previous = charges.find(row => row.providerTransactionId !== current.providerTransactionId);
  if (!previous) return null;
  if (current.currency !== previous.currency) return { current, previous, difference: null };
  const cost = (row: T) => BigInt(row.amountMinor.toString().replace(/^-/, ''));
  const difference = cost(current) - cost(previous);
  return difference === 0n ? null : { current, previous, difference };
}

export function nextOutstanding<T extends {date: string; status: string}>(items: T[], today: string) {
  return items.filter(item => item.date >= today && item.status !== 'matched')
    .sort((left, right) => left.date.localeCompare(right.date))[0];
}
