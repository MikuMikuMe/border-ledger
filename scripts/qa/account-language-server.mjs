/** Disposable loopback server. The app, Worker routes and signature verification are real. */
import { realpathSync } from 'node:fs'
import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { createServer as createViteServer } from 'vite'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'

const users = ['owner', 'second']
const issuer = 'https://access.example.com'
const audience = 'tenant-route-audience'
const token = () => randomBytes(24).toString('hex')

function mobileCredentials(req, res, id, {secret, tokens}) {
  if (req.headers['x-qa-run'] !== secret || !tokens.has(id)) return res.writeHead(403).end()
  res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({
    userId:id, ledgerId:id === 'owner' ? 'personal' : 'second-ledger', accessToken:tokens.get(id),
  }))
}

function signIn(res, url, cookies) {
  const id = users.find(user => cookies.get(user) === url.searchParams.get('ticket'))
  if (!id) return res.writeHead(403).end()
  res.writeHead(303, {
    'set-cookie':'qa='+cookies.get(id)+'; SameSite=Strict; HttpOnly; Path=/api',
    'cache-control':'no-store', 'referrer-policy':'no-referrer', location:'/app',
  }).end()
}

const excludedHeaders = new Set(['cookie','host','cf-access-jwt-assertion','origin','referer'])

function routeHeaders(req, {cookies, claims, origin, routeOrigin}) {
  const session = (req.headers.cookie ?? '').split('; ')
  const webId = users.find(id => session.includes('qa='+cookies.get(id)))
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value !== 'string' || excludedHeaders.has(key)) continue
    headers.set(key, value)
  }
  if (webId) headers.set('Cf-Access-Jwt-Assertion', claims.get(webId))
  if (req.headers.origin === origin) headers.set('origin', routeOrigin)
  return headers
}

async function forwardApi(req, res, url, context) {
  const {routeOrigin, callRoute, env, events} = context
  const headers = routeHeaders(req, context)
  const parts = []
  for await (const part of req) parts.push(part)
  const request = new Request(routeOrigin+url.pathname+url.search, {
    method:req.method, headers,
    ...(['POST','PATCH','PUT','DELETE'].includes(req.method) ? {body:Buffer.concat(parts)} : {}),
  })
  const response = await callRoute(env, request)
  events.push({path:url.pathname, method:req.method, status:response.status, time:Date.now()})
  res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()))
}

function isLanguageWrite(req, url) {
  return url.pathname === '/api/account/language' && req.method === 'PATCH'
}

export async function startLanguageFixture(port = 18197) {
  const vite = await createViteServer({server:{middlewareMode:true,hmr:false,host:'127.0.0.1',fs:{allow:[process.cwd(),realpathSync('node_modules')]}},appType:'spa'})
  const {createSqliteD1Fixture} = await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts')
  const {seedRouteTenants,callRoute,routeOrigin} = await vite.ssrLoadModule('/tests/helpers/tenant-routes.ts')
  const fixture = createSqliteD1Fixture()
  const {tokens,env} = await seedRouteTenants(fixture.db)
  const keys = await generateKeyPair('RS256'), jwk = await exportJWK(keys.publicKey)
  const claims = new Map(), cookies = new Map()
  for (const id of users) {
    claims.set(id, await new SignJWT({}).setSubject(id+'-subject').setAudience(audience).setIssuer(issuer)
      .setProtectedHeader({alg:'RS256',kid:'qa'}).setIssuedAt().setExpirationTime('30m').sign(keys.privateKey))
    cookies.set(id,token())
  }
  const originalFetch = globalThis.fetch
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.href === issuer+'/cdn-cgi/access/certs') return Promise.resolve(Response.json({keys:[{...jwk,kid:'qa',alg:'RS256'}]}))
    if (url.hostname === '127.0.0.1') return originalFetch(input,options)
    return Promise.reject(new RangeError('External request prohibited in local QA'))
  }
  const secret = token(), events = []
  let disconnected = false
  const host = '127.0.0.1:'+port
  const origin = 'http://'+host
  const context = {secret, tokens, cookies, claims, origin, routeOrigin, callRoute, env, events}
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.host !== host) return res.writeHead(403).end()
      const url = new URL(req.url, origin)
      if (url.pathname.startsWith('/__qa/mobile/')) {
        const id = url.pathname.slice('/__qa/mobile/'.length)
        return mobileCredentials(req, res, id, context)
      }
      if (url.pathname === '/__qa/sign-in') return signIn(res, url, cookies)
      if (!url.pathname.startsWith('/api/')) return vite.middlewares(req, res)
      if (disconnected && isLanguageWrite(req, url)) return res.destroy()
      await forwardApi(req, res, url, context)
    } catch {
      res.writeHead(500,{'content-type':'application/json'}).end('{"error":"Local QA fixture failed"}')
    }
  })
  const close = async () => {globalThis.fetch=originalFetch;server.closeAllConnections();if(server.listening)await new Promise(r=>server.close(r));fixture.close();await vite.close()}
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
  } catch (error) {await close(); throw error}
  const db = fixture.db
  async function financialDigest() {
    const result = {}
    for (const [table,order] of [['transactions','id'],['ledger_preferences','ledger_id'],['accounts','id']]) {
      const data = await db.prepare('SELECT * FROM '+table+' ORDER BY '+order).all()
      result[table] = createHash('sha256').update(JSON.stringify(data.results)).digest('hex')
    }
    return result
  }
  return {url:origin, secret, cookies, tokens, events, close, financialDigest,
    disconnectWebWrites(value) { disconnected = value },
    languages:async()=> (await db.prepare('SELECT * FROM account_languages ORDER BY user_id').all()).results }
}
