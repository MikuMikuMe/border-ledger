import { isLocale, type Locale } from '../shared/i18n/locales';
import type { D1Database } from './db-types';
import { financialAuthorityPredicate, type FinancialContext } from './financial-authority';
import { apiSecurityHeaders, readJsonBody } from './security';
import type { VerifiedIdentityBinding } from './tenant-context';

type WebIdentity = VerifiedIdentityBinding & { expiresAt?: number };
interface Change { language: Locale; expectedRevision: number }
interface Pair { language: Locale | null; revision: number }
interface Predicate { sql: string; bindings: unknown[] }

function validRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function validChange(input: unknown): input is Change {
  if (input === null || typeof input !== 'object') return false;
  if (Object.keys(input).length !== 2) return false;
  if (!('language' in input) || !isLocale(input.language)) return false;
  return 'expectedRevision' in input && validRevision(input.expectedRevision);
}

function requestAuthority(context: FinancialContext, writing: boolean, web?: WebIdentity): Predicate {
  const base = financialAuthorityPredicate(context, writing ? 'preferences:write' : 'ledger:read');
  if (!web) return base;
  return {
    sql: base.sql + ` AND EXISTS (SELECT 1 FROM user_identities WHERE user_id=? AND issuer=? AND subject=?)
      AND (? IS NULL OR unixepoch() < ?)`,
    bindings: [...base.bindings, context.userId, web.issuer, web.subject, web.expiresAt ?? null, web.expiresAt ?? null],
  };
}

function reply(body: unknown, status = 200) {
  return Response.json(body, {status, headers: apiSecurityHeaders()});
}

async function current(db: D1Database, userId: string, auth: Predicate, status: number) {
  // A missing preference and a missing authority have different outcomes.
  const pair = await db.prepare(`SELECT p.language, COALESCE(p.revision, 0) AS revision
    FROM (SELECT ? AS user_id) a LEFT JOIN account_languages p USING(user_id)
    WHERE ${auth.sql}`).bind(userId, ...auth.bindings).first<Pair>();
  return pair ? reply(pair, status) : reply({code:'access_not_enabled'}, 403);
}

async function update(db: D1Database, userId: string, auth: Predicate, change: Change) {
  const { language, expectedRevision } = change;
  const pair = await db.prepare(`INSERT INTO account_languages(user_id, language, revision)
    SELECT ?, ?, ? + 1 WHERE ${auth.sql} AND
      COALESCE((SELECT revision FROM account_languages WHERE user_id=?), 0)=?
    ON CONFLICT(user_id) DO UPDATE SET language=excluded.language, revision=excluded.revision
    RETURNING language, revision`)
    .bind(userId, language, expectedRevision, ...auth.bindings, userId, expectedRevision).first<Pair>();
  return pair ? reply(pair) : current(db, userId, auth, 409);
}

export async function accountLanguage(request: Request, db: D1Database, context: FinancialContext, identity?: WebIdentity) {
  if (new URL(request.url).search) return reply({code:'invalid_request'}, 400);
  const writing = request.method === 'PATCH';
  const auth = requestAuthority(context, writing, identity);
  if (request.method === 'GET') return current(db, context.userId, auth, 200);
  if (!writing) return reply({code:'method_not_allowed'}, 405);
  const change = await readJsonBody<unknown>(request, 2048);
  return validChange(change) ? update(db, context.userId, auth, change) : reply({code:'invalid_request'}, 400);
}
