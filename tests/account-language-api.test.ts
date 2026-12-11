import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { VERIFIED_WEB_ENV, VERIFIED_WEB_HEADERS, provisionWebOwner } from './helpers/web-identity';
import { callRoute, routeRequest, seedRouteTenants } from './helpers/tenant-routes';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { localeTags } from '../shared/i18n/locales';

const web = '/api/account/language';
const mobile = '/api/mobile/v1/account/language';
let fixture: ReturnType<typeof createSqliteD1Fixture>;
let seeded: Awaited<ReturnType<typeof seedRouteTenants>>;
beforeEach(async () => {
  fixture = createSqliteD1Fixture();
  seeded = await seedRouteTenants(fixture.db);
  await provisionWebOwner(fixture.db);
});
afterEach(() => { vi.restoreAllMocks(); fixture.close(); });
function request(client: 'web'|'mobile', body?: unknown, user = 'owner', query = '') {
  const identity = client === 'web' ? {web: VERIFIED_WEB_HEADERS['Cf-Access-Jwt-Assertion']} : {token: seeded.tokens.get(user)!};
  return callRoute({...seeded.env,...VERIFIED_WEB_ENV}, routeRequest((client === 'web' ? web : mobile) + query, identity, body === undefined ? 'GET':'PATCH', body));
}
async function pair(response: Response, status: number, language: string|null, revision: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({language,revision});
}
it('shares a user language across routes independently of other users and ledger preferences', async () => {
  const before = await fixture.db.prepare('SELECT * FROM ledger_preferences ORDER BY ledger_id').all();
  await pair(await request('web'),200,null,0);
  await pair(await request('mobile',{language:'fr',expectedRevision:0},'second'),200,'fr',1);
  const preferences = () => callRoute({...seeded.env,...VERIFIED_WEB_ENV}, routeRequest('/api/preferences',{web:VERIFIED_WEB_HEADERS['Cf-Access-Jwt-Assertion']}));
  const legacy = await (await preferences()).json();
  for (const [i,language] of localeTags.entries()) {
    const old = await fixture.db.prepare('SELECT user_id,revision FROM account_languages').all<{user_id:string;revision:number}>();
    const client = i % 2 ? 'web' : 'mobile';
    await pair(await request(client,{language,expectedRevision:i}),200,language,i+1);
    await pair(await request(client === 'web' ? 'mobile':'web'),200,language,i+1);
    await pair(await request('mobile',undefined,'second'),200,'fr',1);
    const fresh = await fixture.db.prepare('SELECT user_id,revision FROM account_languages').all<{user_id:string;revision:number}>();
    expect(fresh.results.filter(row=>!old.results.some(prev=>prev.user_id===row.user_id && prev.revision===row.revision)).map(row=>row.user_id)).toEqual(['owner']);
  }
  expect(await (await preferences()).json()).toEqual(legacy);
  expect(await fixture.db.prepare('SELECT * FROM ledger_preferences ORDER BY ledger_id').all()).toEqual(before);
});
it.each(['web','mobile'] as const)('validates %s input and rejects client-selected identity',async client => {
  for (const input of [{language:'de',expectedRevision:0},{language:'en',expectedRevision:-1},{language:'en',expectedRevision:0.5},{language:'en',expectedRevision:'0'},{language:'en'},{language:'en',expectedRevision:0,userId:'second'}]) {
    expect((await request(client,input)).status).toBe(400);
  }
  expect((await request(client, {language:'ja',expectedRevision:0},'owner','?userId=second')).status).toBe(400);
  await pair(await request(client),200,null,0);
  await pair(await request('mobile',undefined,'second'),200,null,0);
});
it('requires web authentication and a compatible native owner session', async () => {
  const unavailable = [
    [routeRequest(web, {web:''}),401],
    [routeRequest(mobile,{token:''}),401],
  ] as const;
  for (const [req,status] of unavailable) {
    const response = await callRoute(seeded.env, req);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  }
  const legacy = routeRequest(mobile,{token:seeded.tokens.get('owner')!});
  legacy.headers.delete('X-Ledger-Protocol');
  expect((await callRoute(seeded.env,legacy)).status).toBe(426);
});
it('keeps a changed browser session distinct from a language revision conflict', async () => {
  const req = routeRequest(web, { web: VERIFIED_WEB_HEADERS['Cf-Access-Jwt-Assertion'] }, 'PATCH',
    { language: 'ja', expectedRevision: 0 });
  req.headers.set('X-Ledger-Expected-Session', 'previous-session');
  const response = await callRoute({ ...seeded.env, ...VERIFIED_WEB_ENV }, req);
  expect(response.status).toBe(409);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toMatchObject({ code: 'session_changed', retryable: false });
  await pair(await request('web'), 200, null, 0);
});

it('adds the preference to existing databases without preselecting a language', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('owner')");
    db.exec(readFileSync(new URL('../worker/migrations/0041-account-language.sql',import.meta.url),'utf8'));
    expect(db.prepare('SELECT * FROM account_languages').all()).toEqual([]);
    const insert = db.prepare('INSERT INTO account_languages VALUES (?,?,?)');
    expect(() => insert.run('missing-user','ja',1)).toThrow();
    expect(() => insert.run('owner','not-supported',1)).toThrow();
    expect(() => insert.run('owner','ja',0)).toThrow();
    insert.run('owner','ja',1);
    expect(() => insert.run('owner','fr',2)).toThrow();
  } finally { db.close(); }
});
it('elects one winner for concurrent first inserts and subsequent edits',async () => {
  await pair(await request('web',{language:'es',expectedRevision:9}),409,null,0);
  for (const revision of [0,1]) {
    const writes = await Promise.all([request('web',{language:'es',expectedRevision:revision}),request('mobile',{language:'fr',expectedRevision:revision})]);
    expect(writes.map(r=>r.status).sort()).toEqual([200,409]);
    const current = await (await request('web')).json();
    expect(current).toMatchObject({revision:revision+1});
    for (const write of writes) expect(await write.json()).toEqual(current);
  }
});
it.each([
  ['web', "UPDATE users SET status='disabled' WHERE id='owner'"],
  ['mobile', "UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE id='owner-family'"],
] as const)('checks %s authority inside the write statement', async (client,sql) => {
  const prepare = fixture.db.prepare.bind(fixture.db);
  const change = prepare(sql);
  let applied: Promise<unknown> | undefined;
  let revoked = false;
  vi.spyOn(fixture.db,'prepare').mockImplementation(query => {
    if (!revoked && query.includes('INSERT INTO account_languages')) {
      revoked = true;
      applied = change.run(); // Fixture executes SQLite synchronously.
    }
    return prepare(query);
  });
  const result = await request(client,{language:'ja',expectedRevision:0});
  await applied;
  expect(revoked).toBe(true);
  expect(result.status).toBe(403);
  expect(await result.json()).not.toHaveProperty('revision');
  expect(await prepare('SELECT COUNT(*) AS count FROM account_languages').first('count')).toBe(0);
});
