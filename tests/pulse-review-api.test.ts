import {afterEach,expect,it} from 'vitest';
import {VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS,provisionWebOwner} from './helpers/web-identity';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {seedReview,seedReversal} from './fixtures/pulse-review';
import type {readWebReview} from '../worker/web-review';
import worker from '../worker/index';

type ReviewPage=Awaited<ReturnType<typeof readWebReview>>;
async function reviewPage(response:Response):Promise<ReviewPage>{
  expect(response.status).toBe(200);
  return response.json();
}

const origin='https://pf.example.com';
const path='/api/review/alerts';
const fixtures:ReturnType<typeof createSqliteD1Fixture>[]=[];
afterEach(()=>fixtures.splice(0).forEach(value=>value.close()));
async function setup(mode='link'){
  const fixture=createSqliteD1Fixture();fixtures.push(fixture);
  const {db}=fixture;
  await provisionWebOwner(db);
  if(mode==='reversal')await seedReversal(db);
  else if(mode==='other-reference')await seedReversal(db,'other');
  else await seedReview(db,mode==='conflict');
  const env={DB:db,...VERIFIED_WEB_ENV,LEDGER_APP_ORIGIN:origin,ASSETS:{fetch:async()=>new Response(null,{status:404})}};
  const send=(body?:object,headers:Record<string,string>=VERIFIED_WEB_HEADERS,endpoint=path)=>worker.fetch(new Request(origin+endpoint,{
    headers:{origin,'content-type':'application/json',...headers},method:body?'PATCH':'GET',body:body?JSON.stringify(body):undefined,
  }),env);
  return {db,send};
}
const keep={eventId:'review-event',expectedRevision:1,decision:'keep_separate'};
it('reads the original evidence and publishes one bounded link with no duplicate notice',async()=>{
  const {db,send}=await setup();
  const {items,reviewCount}=await reviewPage(await send());
  expect(reviewCount).toBe(1);
  expect(items[0].direction).toBe('outflow');
  expect(items[0].sourceEvidence.notificationPostedAt).toBe('2026-12-12T19:42:09Z');
  const write={...keep,decision:'link',...items[0].linkAction};
  expect((await send(write)).status).toBe(200);
  expect((await send(write)).status).toBe(409);
  expect(await (await send(undefined,VERIFIED_WEB_HEADERS,'/api/transactions')).json()).toMatchObject({reviewCount:0,transactions:[{id:'owner-tx-2',amount_minor:-3000}]});
  expect(await db.prepare('SELECT COUNT(*) n FROM alert_event_links').first()).toEqual({n:1});
});
it('rejects an alias alone, competing revisions, foreign origin, stale sessions and missing authority',async()=>{
  const {send}=await setup('conflict');
  expect((await send(keep,{})).status).toBe(401);
  expect((await send(keep,{...VERIFIED_WEB_HEADERS,origin:'https://other.example.com'})).status).toBe(403);
  expect((await send(keep,{...VERIFIED_WEB_HEADERS,'X-Ledger-Expected-Session':'stale'})).status).toBe(409);
  expect((await send({...keep,alias:'Metro'})).status).toBe(400);
  expect((await send({...keep,eventId:'unknown'})).status).toBe(404);
  expect((await send({...keep,decision:'ignore'})).status).toBe(200);
  expect((await send(keep)).status).toBe(409);
  expect(await reviewPage(await send())).toMatchObject({reviewCount:0,items:[{state:'non_spending',linkAction:null}]});
});
it('publishes a supported partial reversal once and preserves the original capture',async()=>{
  const {db,send}=await setup('reversal');
  const page=await reviewPage(await send());
  const action=page.items.find(item=>item.eventId==='reversal')?.linkAction;
  expect(action).toEqual({targetId:'review-event',candidateTransactionId:'owner-tx-1',
    relation:'partially_reverses',allocatedMoney:{currency:'CAD',amountMinor:500}});
  const decision={eventId:'reversal',expectedRevision:1,decision:'link',...action};
  expect((await send(decision)).status).toBe(200);
  expect((await send(decision)).status).toBe(409);
  expect(await db.prepare("SELECT amount_minor FROM effective_transactions WHERE id='owner-tx-1'").first()).toEqual({amount_minor:-2500});
  const adjusted=await reviewPage(await send());
  expect(adjusted.reviewCount).toBe(0);
  expect(adjusted.items.find(item=>item.eventId==='review-event')).toMatchObject({
    affectedMoney:{amountMinor:2500},sourceEvidence:{eventMoney:{amountMinor:3000}},
  });
});

it('withholds a reversal target when the original is off page or bank references differ',async()=>{
  const {send}=await setup('reversal');
  const limited=await send(undefined,VERIFIED_WEB_HEADERS,path+'?limit=1');
  const first=await reviewPage(limited);
  const next=await send(undefined,VERIFIED_WEB_HEADERS,path+'?limit=1&cursor='+first.page.nextCursor);
  const second=await reviewPage(next);
  const reversal=(items:ReviewPage['items'])=>items.find(item=>item.eventId==='reversal');
  expect(reversal([...first.items,...second.items])?.linkAction).toBeNull();
  const other=await setup('other-reference');
  expect(reversal((await reviewPage(await other.send())).items)?.linkAction).toBeNull();
});
