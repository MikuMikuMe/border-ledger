type Scope = { ownerId: string; ledgerId: string };
type Transaction = Scope & {
  id: string;
  revision: number;
  occurredAt: string;
  merchant: string;
  currency: 'CAD' | 'CNY';
  kind: string;
  signedMinorUnits: string;
  status: string;
};
type Options = { rows: number; seed: string | number };
export function createFixture(options: Options): Options & {
  storageId: string;
  revision: number;
  clock: string;
  transactions: Transaction[];
  rates: { date: string; numerator: number; denominator: number }[];
  providers: { enabled: boolean };
  oracle: {
    revision: number;
    totalCents: number;
    ledgers: (Scope & { totalCents: number; original: Record<'CAD' | 'CNY', number> })[];
    fx: { purchaseCents: number; refundedCents: number; partialCents: number; pendingFen: number };
  };
};
export function validateFixture(fixture: unknown): true;
