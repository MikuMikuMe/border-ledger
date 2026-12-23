import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {applyMigrations, createD1Fixture, currentMigrationNames} from './helpers/d1';
import {provisionWebOwner, VERIFIED_WEB_ENV} from './helpers/web-identity';
import {sealAiCredential} from '../worker/ai-crypto';
import {callRoute, routeRequest, seedRouteTenants} from './helpers/tenant-routes';

const configuration = {provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'original',credential:'synthetic'};
const purchase = {kind:'text', provider:'openai', purchase:'Paid Metro for lunch'};
const outgoing = vi.fn(async () => Response.json({choices:[{message:{content:'{"merchant":"Metro"}'}}]}));
let snapshot: Awaited<ReturnType<typeof createD1Fixture>>;
let tenants: Awaited<ReturnType<typeof seedRouteTenants>>;

function service(mode: string, mobile = false) {
  const env = {...tenants.env, ...VERIFIED_WEB_ENV, AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32), PULSE_PROVIDER_MODE:mode};
  const identity = mobile ? {token:tenants.tokens.get('owner')!} : {web:'fixture-verified-owner'};
  const root = mobile ? '/api/mobile/v1/analysis' : '/api/analysis';
  const send = (body:unknown, path = '/pulse', method = 'POST') =>
    callRoute(env, routeRequest(root + path, identity, method, body));
  async function approve<T extends {kind:string}>(change: T) {
    const response = await send({version:1, operation:'preview', change});
    expect(response.status).toBe(200);
    const {proof} = await response.json();
    return {version:1, operation:change.kind === 'text' ? 'confirm' : change.kind, change, proof, consent:true};
  }
  return {send, approve};
}

const active = () => service('active');
const profile = () => snapshot.db.prepare('SELECT revision,forget_generation FROM pulse_settings WHERE ledger_id=?').bind('personal').first();
const permissionCount = () => snapshot.db.prepare('SELECT COUNT(*) AS n FROM pulse_permissions').first('n');

beforeEach(async () => {
  snapshot = await createD1Fixture(currentMigrationNames.filter(name => name < '0044'));
  tenants = await seedRouteTenants(snapshot.db);
  await provisionWebOwner(snapshot.db);
  // As the Worker of that time saved it.
  const {credential, ...saved} = configuration;
  const {ciphertext, iv} = await sealAiCredential(credential, 'ab'.repeat(32), {userId:'owner', ledgerId:'personal', provider:'openai'});
  await snapshot.db.prepare(`INSERT INTO ai_credentials(ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision,sharing_confirmed)
    VALUES('personal','owner',?,?,?,?,?,?,0)`).bind(saved.provider, saved.endpoint, saved.model, ciphertext, iv, crypto.randomUUID()).run();
  await applyMigrations(snapshot.db, currentMigrationNames);
  vi.stubGlobal('fetch', outgoing);
}, 30000);

afterEach(async () => {
  vi.unstubAllGlobals();
  outgoing.mockClear();
  await snapshot?.dispose();
});

describe('Migration happy', () => {
  it('preserves Forget and denies stale edits through recovery and reactivation', async () => {
    const web = active();
    const remember = {kind:'edit',expectedGeneration:0,expectedRevision:1,remember:{
      value:{type:'summary',frequency:'weekly'},origin:'explicit',expiresAt:Math.floor(Date.now()/1000)+3600,
    }};
    expect((await web.send(await web.approve(remember))).status).toBe(200);
    const stale = await web.approve({...remember,expectedRevision:2});
    const android = service('paused', true);
    const forget = {kind:'forget',clearAll:true,expectedGeneration:0,expectedRevision:2};
    expect((await android.send(await android.approve(forget))).status).toBe(200);
    expect(await profile()).toEqual({revision:3,forget_generation:1});
    expect((await web.send(stale)).status).toBe(409);
    const current = await web.send({version:1,operation:'read'});
    expect(await current.json()).toMatchObject({settings:{memory:[],sharing:[],revision:3,forgetGeneration:1}});
    expect(outgoing).not.toHaveBeenCalled();
  });
});

describe('Migration failure', () => {
  it('suspends provider sends on both clients without suspending local reads', async () => {
    // A non-Ask purchase send needs the saved one-time consent now.
    await snapshot.db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES('personal','owner') ON CONFLICT DO NOTHING").run();
    const revision = await snapshot.db.prepare("SELECT revision FROM ai_credentials WHERE ledger_id='personal'").first('revision');
    await snapshot.db.prepare("INSERT INTO pulse_sharing VALUES('personal','owner','openai',?,1,1)").bind(revision).run();
    for (const mobile of [true,false]) {
      const approved = await service('active', mobile).approve(purchase);
      const recovery = service('paused', mobile);
      expect((await recovery.send(approved)).status).toBe(503);
      expect((await recovery.send({version:1,operation:'read'})).status).toBe(200);
      for (const path of ['/run','/chat','/merchants/suggest']) expect((await recovery.send({},path)).status).toBe(503);
    }
    expect(await permissionCount()).toBe(0);
    expect(outgoing).not.toHaveBeenCalled();
  });

  it('rejects consumed and pending approvals after restoring the exact provider configuration', async () => {
    const {send,approve} = active();
    const saved = await snapshot.db.prepare("SELECT revision FROM ai_credentials WHERE ledger_id='personal'").first('revision');
    const sharing = {provider:'openai',configurationRevision:saved,merchantSummary:true,transactionDetails:true};
    const change = {kind:'edit',sharing,expectedRevision:1,expectedGeneration:0};
    expect((await send(await approve(change))).status).toBe(200);
    const consumed = await approve(purchase);
    const pending = await approve(purchase);
    expect((await send(consumed)).status).toBe(200);
    expect(outgoing).toHaveBeenCalledOnce();
    expect(await permissionCount()).toBe(1);
    // The spent nonce stays even though the provider update below deletes the receipt.
    expect((await snapshot.db.prepare('SELECT COUNT(*) AS n FROM pulse_provider_nonces').first('n'))).toBe(1);
    outgoing.mockClear();
    for (const model of ['replacement','original']) {
      await snapshot.db.prepare("UPDATE ai_credentials SET model=? WHERE ledger_id='personal'").bind(model).run();
    }
    expect(await profile()).toEqual({revision:4,forget_generation:0});
    // The provider update also deleted the saved consent, so the confirm refuses the send.
    for (const approval of [consumed,pending]) expect((await send(approval)).status).toBe(400);
    expect(await permissionCount()).toBe(0);
    expect((await snapshot.db.prepare('SELECT COUNT(*) AS n FROM pulse_provider_nonces').first('n'))).toBe(1);
    expect(await snapshot.db.prepare('SELECT COUNT(*) AS n FROM pulse_sharing').first('n')).toBe(0);
    expect(outgoing).not.toHaveBeenCalled();
  });

  it('rejects a replayed proof after a provider restore that only changes the model back, never a fresh one', async () => {
    // A non-Ask purchase send needs the saved one-time consent now.
    await snapshot.db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES('personal','owner') ON CONFLICT DO NOTHING").run();
    const revision = await snapshot.db.prepare("SELECT revision FROM ai_credentials WHERE ledger_id='personal'").first('revision');
    await snapshot.db.prepare("INSERT INTO pulse_sharing VALUES('personal','owner','openai',?,1,1)").bind(revision).run();
    const {send,approve} = active();
    const spent = await approve(purchase);
    expect((await send(spent)).status).toBe(200);
    expect(outgoing).toHaveBeenCalledOnce();
    outgoing.mockClear();
    for (const model of ['replacement','original']) {
      await snapshot.db.prepare("UPDATE ai_credentials SET model=? WHERE ledger_id='personal'").bind(model).run();
    }
    expect((await send(spent)).status).not.toBe(200);
    expect(outgoing).not.toHaveBeenCalled();
    // The provider update deleted the saved consent; give it again before a fresh send.
    await snapshot.db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES('personal','owner') ON CONFLICT DO NOTHING").run();
    const restored = await snapshot.db.prepare("SELECT revision FROM ai_credentials WHERE ledger_id='personal'").first('revision');
    await snapshot.db.prepare("INSERT INTO pulse_sharing VALUES('personal','owner','openai',?,1,1)").bind(restored).run();
    const fresh = await approve(purchase);
    expect((await send(fresh)).status).toBe(200);
    expect(outgoing).toHaveBeenCalledOnce();
  });
});
