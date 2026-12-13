import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it, vi } from 'vitest';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { callRoute, routeOrigin, seedRouteTenants } from './helpers/tenant-routes';

function requestHeaders(incoming: IncomingMessage) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (typeof value === 'string') headers.set(name, value);
  }
  return headers;
}

async function routeRequest(incoming: IncomingMessage) {
  const body: Buffer[] = [];
  for await (const chunk of incoming) body.push(Buffer.from(chunk));
  const headers = requestHeaders(incoming);
  return new Request(new URL(incoming.url ?? '/', routeOrigin), {
    method: incoming.method, headers, body: body.length ? Buffer.concat(body).toString() : undefined,
  });
}

function languageServer(env: Parameters<typeof callRoute>[0]) {
  return createServer(async (incoming, outgoing) => {
    try {
      const result = await callRoute(env, await routeRequest(incoming));
      outgoing.writeHead(result.status, Object.fromEntries(result.headers));
      outgoing.end(await result.text());
    } catch { outgoing.writeHead(500); outgoing.end(); }
  });
}

async function listenOnLoopback(server: ReturnType<typeof createServer>) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected loopback socket');
  return 'http://127.0.0.1:' + address.port;
}

it('persists a signed web session choice over HTTP for its native owner, preserving the second account', async () => {
  const fixture = createSqliteD1Fixture();
  const network = globalThis.fetch;
  const { env, tokens } = await seedRouteTenants(fixture.db);
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...await exportJWK(publicKey), kid: 'language-test', alg: 'RS256' };
  const signed = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setIssuer(env.ACCESS_TEAM_DOMAIN).setAudience(env.ACCESS_AUDIENCE).setSubject('owner-subject')
    .setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const keys = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (String(url) !== env.ACCESS_TEAM_DOMAIN + '/cdn-cgi/access/certs') throw new Error('Unexpected outbound request');
    return Response.json({ keys: [jwk] });
  });
  const server = languageServer(env);
  try {
    const base = await listenOnLoopback(server);
    const route = async (client: 'web' | 'mobile', user: 'owner' | 'second', change?: {language:string;expectedRevision:number}) => {
      const headers = new Headers({origin:routeOrigin, 'content-type':'application/json','X-Ledger-Protocol':'2'});
      if (client === 'web') headers.set('Cf-Access-Jwt-Assertion', signed);
      else headers.set('Authorization', 'Bearer ' + tokens.get(user));
      const path = client === 'web' ? '/api/account/language' : '/api/mobile/v1/account/language';
      const result = await network(base + path, {headers, method:change ? 'PATCH' : 'GET',body:JSON.stringify(change)});
      const cache = result.headers.get('cache-control');
      const pair: unknown = await result.json();
      expect(cache).toBe('private, no-store');
      return {status:result.status,pair};
    };
    const absent = {status:200,pair:{language:null,revision:0}};
    const japanese = {status:200,pair:{language:'ja',revision:1}};
    expect(await route('web','owner')).toEqual(absent);
    expect(await route('web','owner',{language:'ja',expectedRevision:0})).toEqual(japanese);
    expect(await route('mobile','owner')).toEqual(japanese);
    expect(await route('mobile','owner',{language:'es',expectedRevision:0})).toEqual({...japanese,status:409});
    expect(await route('mobile','owner',{language:'es',expectedRevision:1})).toEqual({status:200,pair:{language:'es',revision:2}});
    expect(await route('web','owner')).toEqual({status:200,pair:{language:'es',revision:2}});
    expect(await route('mobile','second')).toEqual(absent);
  } finally {
    keys.mockRestore();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    fixture.close();
  }
});
