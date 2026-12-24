import type { D1Database } from './db-types';

export interface LedgerContext {
  userId: string;
  ledgerId: string;
}

export interface VerifiedIdentityBinding {
  issuer: string;
  subject: string;
}

export type VerifiedEmailIdentityBinding = VerifiedIdentityBinding & { email?: string | null };

export function normalizeAllowlistEmail(email: string | null | undefined): string | null {
  if (typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  if (!isPlausibleEmail(normalized)) return null;
  return normalized;
}

function isPlausibleEmail(email: string) {
  if (email.length < 3 || email.length > 320) return false;
  const at = email.indexOf('@');
  if (at <= 0) return false;
  if (at !== email.lastIndexOf('@')) return false;
  return email.slice(at + 1).includes('.') && !/\s/.test(email);
}

interface ExactIdentityRow extends LedgerContext {
  status: string;
}

interface AllowlistRow {
  userId: string;
  ledgerId: string;
  status: string;
}

async function readExactIdentityRow(db: D1Database, identity: VerifiedIdentityBinding): Promise<ExactIdentityRow | null> {
  try {
    return await db.prepare(`SELECT u.id AS userId, l.id AS ledgerId, u.status AS status
      FROM user_identities i JOIN users u ON u.id = i.user_id JOIN ledgers l ON l.user_id = u.id
      WHERE i.issuer = ? AND i.subject = ?`)
      .bind(identity.issuer, identity.subject).first<ExactIdentityRow>();
  } catch (error) {
    throw ledgerUnavailableOrAccess(error);
  }
}

async function readAllowlistRow(db: D1Database, email: string): Promise<AllowlistRow | null> {
  try {
    return await db.prepare(`SELECT a.user_id AS userId, a.ledger_id AS ledgerId, u.status AS status
      FROM ledger_email_allowlist a JOIN users u ON u.id = a.user_id JOIN ledgers l ON l.id = a.ledger_id AND l.user_id = a.user_id
      WHERE a.email = ?`).bind(email).first<AllowlistRow>();
  } catch (error) {
    throw ledgerUnavailableOrAccess(error);
  }
}

function activeExactContext(row: ExactIdentityRow | null): LedgerContext | null {
  return row && row.status === 'active' ? { userId: row.userId, ledgerId: row.ledgerId } : null;
}

async function readLedgerContext<T>(read: () => Promise<T | null>): Promise<T> {
  let context: T | null;
  try {
    context = await read();
  } catch (error) {
    throw ledgerUnavailableOrAccess(error);
  }
  if (!context) throw new LedgerAccessError();
  return context;
}

/** Resolve a verified issuer/subject only; this read path never enrolls users. */
export async function resolveLedgerContext(db: D1Database, identity: VerifiedIdentityBinding): Promise<LedgerContext> {
  return readLedgerContext(() => db.prepare(`SELECT u.id AS userId, l.id AS ledgerId
    FROM user_identities i JOIN users u ON u.id = i.user_id JOIN ledgers l ON l.user_id = u.id
    WHERE i.issuer = ? AND i.subject = ? AND u.status = 'active'`)
    .bind(identity.issuer, identity.subject).first<LedgerContext>());
}

/**
 * Resolve a verified Access identity (issuer/subject plus the verified JWT
 * email claim) to a ledger, enrolling the subject only for an operator-created
 * email allowlist row.
 *
 * Precedence:
 * 1. An existing exact (issuer, subject) binding wins when it is active and
 *    either no email is present, the email is not allowlisted, or the exact
 *    binding points at the same user as the allowlist row. If the exact
 *    binding points at a different user than the allowlist row, fail closed
 *    with LedgerAccessError; a subject never moves ledgers.
 * 2. With no exact binding, a non-empty normalized email matching an active
 *    allowlist row enrolls (issuer, subject) -> allowlist user once
 *    (ON CONFLICT DO NOTHING, guarded by the user_identities takeover trigger)
 *    and resolves that user's ledger. A different IdP subject for the same
 *    email therefore reaches the same pre-created ledger.
 * 3. Otherwise fail closed with LedgerAccessError ("Access is not enabled")
 *    and create nothing. Disabled allowlist users are fail-closed.
 *
 * Trade-off: every request with an email claim pays one extra
 * `ledger_email_allowlist` read even when the exact binding is already
 * active. Skipping it would save that read but break the guarantee that an
 * exact binding pointing at a different user than the allowlist row fails
 * closed (case 1), so the read stays. Combining both lookups into one
 * statement would also work but needs care with D1 statement shapes; the
 * two-indexed-read cost is accepted here over weakening precedence.
 *
 * Only callers that verified the JWT (see worker/index.ts accessIdentity and
 * the native approval path) may supply email; never use request headers.
 */
export async function resolveLedgerContextWithEmail(
  db: D1Database,
  identity: VerifiedEmailIdentityBinding,
): Promise<LedgerContext> {
  const email = normalizeAllowlistEmail(identity.email);
  const exact = await readExactIdentityRow(db, identity);
  if (!email) return requireExactContext(exact);
  const allowlist = await readAllowlistRow(db, email);
  if (!allowlist) return requireExactContext(exact);
  if (exact) return exactMatchesAllowlist(exact, allowlist);
  return enrollAllowlistIdentity(db, identity, allowlist);
}

function requireExactContext(exact: ExactIdentityRow | null): LedgerContext {
  const context = activeExactContext(exact);
  if (!context) throw new LedgerAccessError();
  return context;
}

function exactMatchesAllowlist(exact: ExactIdentityRow, allowlist: AllowlistRow): LedgerContext {
  const context = requireExactContext(exact);
  if (context.userId !== allowlist.userId) throw new LedgerAccessError();
  return context;
}

async function enrollAllowlistIdentity(
  db: D1Database,
  identity: VerifiedEmailIdentityBinding,
  allowlist: AllowlistRow,
): Promise<LedgerContext> {
  if (allowlist.status !== 'active') throw new LedgerAccessError();
  try {
    await db.prepare(`INSERT INTO user_identities (issuer, subject, user_id) VALUES (?, ?, ?)
      ON CONFLICT(issuer, subject) DO NOTHING`)
      .bind(identity.issuer, identity.subject, allowlist.userId).run();
  } catch (error) {
    throw ledgerUnavailableOrAccess(error);
  }
  const enrolled = await readExactIdentityRow(db, identity);
  const context = activeExactContext(enrolled);
  if (!context || context.userId !== allowlist.userId) throw new LedgerAccessError();
  return context;
}

/** Operator-only provisioning. Never call from an HTTP authentication path.
 * Bindings must come from independently verified owner identities, not client input.
 * D1 batch rolls back every binding if any existing identity or owner mapping conflicts.
 */
export async function provisionOwnerIdentityBindings(db: D1Database, bindings: readonly VerifiedIdentityBinding[]): Promise<void> {
  if (!bindings.length) throw new Error('Verified owner identity bindings are required');
  if (bindings.some(binding => [binding.issuer, binding.subject].some(value => !value.trim()))) {
    throw new Error('Verified owner identity bindings are required');
  }
  await db.batch(bindings.map(binding => db.prepare(`INSERT INTO user_identities (issuer, subject, user_id)
    VALUES (?, ?, CASE WHEN EXISTS (
      SELECT 1 FROM users u JOIN ledgers l ON l.user_id = u.id
      WHERE u.id = 'owner' AND u.status = 'active' AND l.id = 'personal'
    ) THEN 'owner' ELSE NULL END)
    ON CONFLICT(issuer, subject) DO NOTHING`).bind(binding.issuer, binding.subject)));
}

/** Resolve ownership from an already-authenticated server-side credential or job binding. */
export async function resolveActiveLedgerContext(db: D1Database, ledgerId: string): Promise<LedgerContext> {
  return readLedgerContext(() => db.prepare(`SELECT u.id AS userId, l.id AS ledgerId
    FROM ledgers l JOIN users u ON u.id = l.user_id
    WHERE l.id = ? AND u.status = 'active'`).bind(ledgerId).first<LedgerContext>());
}

export class LedgerAccessError extends Error {
  readonly code = 'access_not_enabled';
  readonly retryable = false;
  readonly status = 403;
  constructor() { super('Access is not enabled'); this.name = 'LedgerAccessError'; }
}

export class LedgerUnavailableError extends Error {
  readonly code = 'ledger_unavailable';
  readonly retryable = true;
  readonly status = 503;
  constructor() {
    super('The ledger database is busy right now. Your data is safe. Try again shortly.');
    this.name = 'LedgerUnavailableError';
  }
}

// Genuine D1 quota/availability signals only. A generic "...database
// unavailable/busy..." message is deliberately NOT matched here: unrelated
// route SQL failures must stay 500 temporarily_unavailable, not be
// reclassified as a busy ledger (see tests/tenant-devices.test.ts).
// D1_ERROR outage strings (network/connection lost, internal error,
// timeout/overloaded) are included narrowly: they are D1 availability
// failures on the identity lookup, not access denials. Arbitrary errors
// still fall through to LedgerAccessError on identity reads.
const LEDGER_UNAVAILABLE_PATTERNS = [
  /exceeded D1'?s (?:free tier )?daily (?:row (?:read|write)|reads?|writes?) limit/i,
  /exceeded D1 (?:free tier )?daily (?:row (?:read|write)|reads?|writes?) limit/i,
  /\bD1\b[^\n]{0,120}\b(?:quota|limit exceeded|overload|timed out|timeout|temporarily unavailable)\b/i,
  /\bD1_(?:ERROR|QUOTA)[^\n]{0,120}\b(?:quota|limit exceeded|overload|timed out|timeout|temporarily unavailable|daily (?:row )?(?:read|write) limit)\b/i,
  /\bD1_ERROR\b[^\n]{0,120}\b(?:network|connection|timed out|timeout|overload|overloaded|internal error)\b/i,
  /SQLITE_(?:BUSY|FULL|IOERR|NOMEM|READONLY|CANTOPEN)\b/,
] as const;

export function isLedgerUnavailableError(error: unknown): boolean {
  if (error instanceof LedgerUnavailableError) return true;
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? '');
  return LEDGER_UNAVAILABLE_PATTERNS.some((pattern) => pattern.test(message));
}

export function toLedgerUnavailableError(error: unknown): LedgerUnavailableError | null {
  return isLedgerUnavailableError(error) ? new LedgerUnavailableError() : null;
}

export function ledgerUnavailableOrAccess(error: unknown): Error {
  return toLedgerUnavailableError(error) ?? new LedgerAccessError();
}

/** Revalidate a previously trusted context before long-running financial work. */
export async function assertActiveLedgerContext(db: D1Database, context: LedgerContext) {
  let active: unknown;
  try {
    active = await db.prepare(`SELECT 1 AS active FROM ledgers l JOIN users u ON u.id = l.user_id
      WHERE l.id = ? AND u.id = ? AND u.status = 'active'`).bind(context.ledgerId, context.userId).first();
  } catch (error) {
    throw ledgerUnavailableOrAccess(error);
  }
  if (!active) throw new LedgerAccessError();
}
