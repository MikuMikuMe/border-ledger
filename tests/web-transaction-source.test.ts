import { provisionWebOwner, VERIFIED_WEB_ENV, VERIFIED_WEB_HEADERS } from './helpers/web-identity';
import { expect, it } from 'vitest';
import worker from '../worker/index';
import type { D1Database } from '../worker/db-types';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { OWNER_LEDGER, SECOND_LEDGER, seedTenants } from './helpers/tenants';

async function addAlert(db: D1Database, scope: typeof OWNER_LEDGER, id: string, bankTime: string | null) {
  const account = scope.userId + '-account';
  const profile = scope.userId + '-profile';
  await db.prepare(`INSERT INTO source_profiles (id,ledger_id,provider,source_kind,display_name,parser_version,status,config_json)
    VALUES (?,?,'boc','wechat','Synthetic BOC','1','approved','{}') ON CONFLICT(id) DO NOTHING`).bind(profile, scope.ledgerId).run();
  await db.prepare(`INSERT INTO alert_events
    (id,event_id,ledger_id,observation_id,source_profile_id,parser_version,notification_posted_at,captured_at,event_time_basis,event_type,direction,account_id,payload_digest,bank_displayed_time,bank_displayed_zone,bank_displayed_precision)
    VALUES (?,?,?,?,?,'1','2026-10-24T07:04:05Z','2026-10-24T07:04:06Z','notification_posted','purchase_notice','outflow',?,'synthetic',?,?,?)`)
    .bind(id, id, scope.ledgerId, id + '-observed', profile, account, bankTime, bankTime && 'Asia/Shanghai', bankTime && 'minute').run();
  await db.prepare(`INSERT INTO transactions (id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
    VALUES (?,?,?,'2026-10-24','Synthetic alert',-100,'CAD','Food','expense','needs_review','alert',?)`)
    .bind(id + '-tx', scope.ledgerId, account, id).run();
  await db.prepare(`INSERT INTO transaction_source_records (id,ledger_id,source_kind,identity_key,transaction_id,account_id,event_id,content_digest)
    VALUES (?,?,'alert',?,?,?,?,'synthetic')`)
    .bind(id + '-source', scope.ledgerId, id, id + '-tx', account, id).run();
}

it('returns documented source timing only for canonical records in the signed-in ledger', async () => {
  const fixture = createSqliteD1Fixture();
  try {
    await seedTenants(fixture.db);
    await provisionWebOwner(fixture.db);
    await addAlert(fixture.db, OWNER_LEDGER, 'bank-time', '2026-10-24 14:58');
    await addAlert(fixture.db, OWNER_LEDGER, 'posted-time', null);
    await addAlert(fixture.db, SECOND_LEDGER, 'outside', '2026-10-24 09:21');
    const env = {
      DB: fixture.db, LEDGER_APP_ORIGIN: 'https://pf.example.com', ...VERIFIED_WEB_ENV,
    } as never;
    const read = (path: string) => worker.fetch(new Request('https://pf.example.com' + path, { headers: VERIFIED_WEB_HEADERS }), env);
    const response = await read('/api/transactions');
    expect(response.status).toBe(200);
    const { transactions } = await response.json() as { transactions: Array<{ id: string; source_time: unknown }> };
    const sourceTimes = Object.fromEntries(transactions.map(({ id, source_time }) => [id, source_time]));
    expect(sourceTimes).toMatchObject({
      'bank-time-tx': { kind: 'bank', time: '2026-10-24 14:58', zone: 'Asia/Shanghai', precision: 'minute' },
      'posted-time-tx': { kind: 'notification', time: '2026-10-24T07:04:05Z', zone: null, precision: null },
      'owner-tx-1': null,
    });
    expect(sourceTimes).not.toHaveProperty('outside-tx');
    const category = await read('/api/category-activity?category=Food');
    expect(category.status).toBe(200);
    expect(await category.json()).toMatchObject({ items: expect.arrayContaining([
      expect.objectContaining({ id: 'bank-time-tx', sourceTime: sourceTimes['bank-time-tx'] }),
    ]) });
  } finally {
    fixture.close();
  }
});
