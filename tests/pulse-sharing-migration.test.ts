import { describe, expect, it } from 'vitest';
import { applyMigrations, createD1Fixture, currentMigrationNames } from './helpers/d1';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { OWNER_LEDGER, seedTenants } from './helpers/tenants';
import { readAiAnalysisPreferences, saveAiConfiguration, updateAiAnalysisPreferences } from '../worker/ai-store';
import type { D1Database } from '../worker/db-types';

async function seed(db: D1Database) {
  await seedTenants(db);
  await db.prepare(`INSERT INTO ai_credentials
    (ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision,sharing_confirmed)
    VALUES ('personal','owner','openai','fixture','model','synthetic','iv','v1',1),
    ('personal','owner','anthropic','fixture','model','synthetic','iv','v1',0),
    ('second-ledger','second','openai','fixture','model','synthetic','iv','v1',1)`).run();
  await db.prepare(`INSERT INTO pulse_settings(ledger_id,user_id,revision)
    VALUES ('personal','owner',7),('second-ledger','second',3)`).run();
}

const choices = `INSERT INTO pulse_sharing VALUES
  ('personal','owner','openai','v1',1,0),
  ('personal','owner','anthropic','v1',0,0),
  ('second-ledger','second','openai','v1',0,1)`;

const options = { appOrigin: 'https://ledger.example', secret: 'ab'.repeat(32) };
const provider = {
  provider: 'openai' as const, endpoint: 'https://api.openai.com/v1/chat/completions', model: 'model', credential: 'synthetic',
};

async function verifyReset(db: D1Database) {
  expect((await db.prepare('SELECT ledger_id,provider,merchant_summary,transaction_details FROM pulse_sharing ORDER BY ledger_id,provider').all()).results)
    .toEqual([
      { ledger_id: 'personal', provider: 'anthropic', merchant_summary: 0, transaction_details: 0 },
      { ledger_id: 'second-ledger', provider: 'openai', merchant_summary: 0, transaction_details: 1 },
    ]);
  expect((await db.prepare('SELECT ledger_id,revision FROM pulse_settings ORDER BY ledger_id').all()).results)
    .toEqual([{ ledger_id: 'personal', revision: 8 }, { ledger_id: 'second-ledger', revision: 3 }]);
  expect(await db.prepare('SELECT count(*) AS n FROM pulse_permissions').first()).toEqual({ n: 0 });
}

describe('provider-scoped sharing migration', () => {
  it.each([true,false])('invalidates approvals across no-op and restored credentials with settings %s', async present => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      if (!present) await db.prepare("DELETE FROM pulse_settings WHERE ledger_id='personal'").run();
      const current = () => db.prepare("SELECT revision FROM pulse_settings WHERE ledger_id='personal'").first('revision');
      const initial = present ? 7 : 1;
      const scope = " WHERE ledger_id='personal' AND provider='openai'";
      await db.prepare(`INSERT INTO pulse_permissions VALUES ('personal','owner','openai','v1','web_search',?,unixepoch()+300,unixepoch())`)
        .bind('a'.repeat(64)).run();
      await db.prepare('UPDATE ai_credentials SET model=model' + scope).run();
      expect(await current()).toBe(initial + 1);
      await db.prepare("UPDATE ai_credentials SET model='temporary'" + scope).run();
      await db.prepare("UPDATE ai_credentials SET model='model'" + scope).run();
      expect(await current()).toBe(initial + 3);
      await db.prepare('DELETE FROM ai_credentials' + scope).run();
      await db.prepare(`INSERT INTO ai_credentials
        (ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision,sharing_confirmed)
        VALUES ('personal','owner','openai','fixture','model','synthetic','iv','v1',1)`).run();
      expect(await current()).toBe(initial + 4);
      expect(await db.prepare("SELECT revision FROM pulse_settings WHERE ledger_id='second-ledger'").first('revision')).toBe(3);
    } finally { close(); }
  });

  it('upgrades real D1 through 0044 and keeps prior Worker writes separate from approvals', async () => {
    const fixture = await createD1Fixture(currentMigrationNames.filter(name => name < '0045'));
    const { db } = fixture;
    try {
      await seed(db);
      await db.prepare(`INSERT INTO ai_credentials(ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision,sharing_confirmed)
        VALUES ('personal','owner','deepseek','https://api.deepseek.com/chat/completions','model','synthetic','iv','v1',0)`).run();
      await db.prepare("UPDATE ai_credentials SET model='changed',revision='v2' WHERE provider='deepseek'").run();
      expect(await db.prepare("SELECT model FROM ai_credentials WHERE provider='deepseek'").first('model')).toBe('changed');
      await updateAiAnalysisPreferences(db, OWNER_LEDGER, { merchantSummary: true, transactionDetails: true, expectedRevision: 1 });
      await applyMigrations(db, currentMigrationNames);
      expect(await db.prepare('SELECT count(*) AS n FROM pulse_sharing').first()).toEqual({ n: 0 });
      await db.prepare(choices).run();
      await updateAiAnalysisPreferences(db, OWNER_LEDGER, { merchantSummary: false, transactionDetails: true, expectedRevision: 2 });
      expect(await readAiAnalysisPreferences(db, OWNER_LEDGER)).toEqual({ merchantSummary: false, transactionDetails: true, revision: 3 });
      expect(await db.prepare("SELECT merchant_summary,transaction_details FROM pulse_sharing WHERE ledger_id='personal' AND provider='openai'").first())
        .toEqual({ merchant_summary: 1, transaction_details: 0 });
      await expect(saveAiConfiguration(db, { ...OWNER_LEDGER, userId: 'second' }, provider, options)).rejects.toThrow('authority invalid');
      await saveAiConfiguration(db, OWNER_LEDGER, provider, options);
      await verifyReset(db);
      await expect(db.prepare("INSERT INTO pulse_sharing VALUES ('personal','owner','openai','v1',1,1)").run()).rejects.toThrow(/sharing needs current provider revision/i);
    } finally { await fixture.dispose(); }
  }, 30000);

  it.each(['endpoint','model','ciphertext','iv','revision','delete'])('invalidates only affected choices after %s', async field => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      await db.prepare(choices).run();
      const sql = field === 'delete' ? 'DELETE FROM ai_credentials' : `UPDATE ai_credentials SET ${field}='replacement'`;
      await db.prepare(sql + " WHERE ledger_id='personal' AND provider='openai'").run();
      await verifyReset(db);
    } finally { close(); }
  });

  it('rejects mismatched owners, empty provider revisions and malformed flags', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      await expect(db.prepare("INSERT INTO pulse_sharing VALUES ('personal','second','openai','v1',0,1)").run()).rejects.toThrow(/sharing needs current provider revision|foreign key/i);
      await expect(db.prepare("INSERT INTO pulse_sharing VALUES ('personal','owner','openai','v1',1,2)").run()).rejects.toThrow(/check constraint/i);
      await db.prepare("UPDATE ai_credentials SET revision='' WHERE ledger_id='personal' AND provider='openai'").run();
      await expect(db.prepare("INSERT INTO pulse_sharing VALUES ('personal','owner','openai','',1,1)").run()).rejects.toThrow(/check constraint/i);
    } finally { close(); }
  });
});
