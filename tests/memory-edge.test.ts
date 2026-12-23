// Edge probes for saved preferences and merchant groups, through the real routes on an in-memory database.
import {describe,expect,it,vi} from 'vitest';
import {base,read,usePulseFixture,weekly} from './helpers/pulse-preferences';
import {OWNER_LEDGER,SECOND_LEDGER} from './helpers/tenants';
import {AskThread} from '../shared/ask-thread';
import {chartSeries} from '../shared/spending-series';
import {readLedgerReport} from '../worker/ledger-reports';
import {listMerchantAliases,readMerchantAliases,removeMerchantAlias,saveMerchantAlias} from '../worker/merchant-aliases';

const fixture=usePulseFixture();
const soon=()=>Math.floor(Date.now()/1000)+3600;
type Client='web'|'owner'|'second';
const post=async(client:Client,body:unknown)=>{const reply=await fixture.request(client,body);return {status:reply.status,body:await reply.json()};};
const memory=async(client:Client)=>(await post(client,read)).body.settings;
async function approve(client:Client,change:Record<string,unknown>){
  const preview=await post(client,{version:1,operation:'preview',change});
  return {status:preview.status,request:{version:1,operation:change.kind,change,proof:preview.body.proof,consent:true}};
}
const note=(topic='travel',extra={})=>({remember:{value:{type:'trend',topic},origin:'explicit',expiresAt:soon(),...extra}});
async function save(client:Client,change:Record<string,unknown>){
  const {revision,forgetGeneration}=await memory(client);
  const {status,request}=await approve(client,{kind:'edit',expectedRevision:revision,expectedGeneration:forgetGeneration,...change});
  return status===200?post(client,request):{status,body:null};
}
type Owner=Pick<typeof OWNER_LEDGER,'userId'|'ledgerId'>;
const insert=({userId,ledgerId}:Owner,id:string,expires:string)=>fixture.db.prepare(`INSERT INTO pulse_memory(ledger_id,user_id,item_id,kind,origin,value_json,created_at,expires_at)
  VALUES(?,?,?,'preference','explicit',?,1,${expires})`).bind(ledgerId,userId,id,JSON.stringify(weekly)).run();
const profile=({userId,ledgerId}:Owner)=>fixture.db.prepare('INSERT INTO pulse_settings(ledger_id,user_id) VALUES(?,?)').bind(ledgerId,userId).run();

describe('merchant groups',()=>{
  it('leaves out every payment of a grouped shop',async()=>{
    await fixture.db.prepare("DELETE FROM transactions WHERE ledger_id='personal'").run();
    for(const [id,merchant,amount] of [['a','Amazon',1000],['b','AMZN Mktp CA',2000],['c','Rail',5000]] as const)
      await fixture.db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
        VALUES(?,'personal','owner-account','2026-03-05',?,?,'CAD','Shopping','expense','confirmed','manual',?)`).bind(id,merchant,-amount,id).run();
    await saveMerchantAlias(fixture.db,OWNER_LEDGER,{alias:'AMZN Mktp CA',canonical:'Amazon'});
    const selection={ownerId:'owner',ledgerId:'personal',accountIds:['owner-account'],timeZone:'America/Toronto',from:'2026-03-01',to:'2026-03-09',lens:'confirmed',
      timeBasis:'accounting_date',transferPolicy:'exclude',reportingCurrency:'CAD',filters:{category:null,currency:null}} as const;
    const thread=new AskThread({identity:OWNER_LEDGER,detailsAllowed:false,evidence:{selection,periodKey:'month'}},
      {read:async scope=>chartSeries(await readLedgerReport(fixture.db,OWNER_LEDGER,scope),scope),send:vi.fn()},()=>{});
    await thread.ask('How much did I spend without Amazon?');
    expect(thread.status).toBe('done');
    expect(thread.turns[0].answer.total).toBe(5000);
  });
});

describe('memory with several windows and owners',()=>{
  it('stays forgotten for every window, and a replay or a stale window cannot bring it back',async()=>{
    expect((await save('web',note())).status).toBe(200);
    const [item]=(await memory('owner')).memory;
    const now=await memory('web');
    const version={expectedRevision:now.revision,expectedGeneration:now.forgetGeneration};
    const edit=await approve('owner',{kind:'edit',...version,...note('cafes',{itemId:item.itemId})});
    const used=await approve('owner',{kind:'edit',...version,useItem:item.itemId});
    const add=await approve('owner',{kind:'edit',...version,...note('cafes')});
    const forget=await approve('web',{kind:'forget',...version,itemId:item.itemId});
    expect((await post('web',forget.request)).status).toBe(200);
    for(const stale of [edit,used,add,forget])expect((await post(stale===forget?'web':'owner',stale.request)).status).toBe(409);
    for(const client of ['web','owner'] as const)expect((await memory(client)).memory).toEqual([]);
    expect(await fixture.db.prepare('SELECT count(*) AS n FROM pulse_memory').first()).toEqual({n:0});
  });
  it('lets exactly one of Forget and a write win when both land together',async()=>{
    await save('web',note());
    const now=await memory('web');
    const version={expectedRevision:now.revision,expectedGeneration:now.forgetGeneration};
    const forget=await approve('web',{kind:'forget',...version,clearAll:true}),write=await approve('owner',{kind:'edit',...version,...note('cafes')});
    const replies=await Promise.all([post('owner',write.request),post('web',forget.request)]);
    expect(replies.map(reply=>reply.status).sort()).toEqual([200,409]);
    const left=(await memory('web')).memory;
    expect(left).toHaveLength(replies[0].status===200?2:0);
  });
  it('never shows, forgets or edits a record of another user, even with its ID',async()=>{
    await profile(SECOND_LEDGER);await profile(OWNER_LEDGER);
    await insert(SECOND_LEDGER,'theirs','unixepoch()+3600');
    expect((await memory('owner')).memory).toEqual([]);
    for(const change of [{kind:'forget',expectedRevision:1,itemId:'theirs'},{...base,useItem:'theirs'},{...base,...note('travel',{itemId:'theirs'})}]){
      const reply=await post('owner',{version:1,operation:'preview',change});
      expect(reply.status).toBe(409);
      expect(JSON.stringify(reply.body)).not.toMatch(/weekly|second/);
    }
    const clear=await approve('owner',{kind:'forget',expectedRevision:1,expectedGeneration:0,clearAll:true});
    expect((await post('owner',clear.request)).status).toBe(200);
    expect((await memory('second')).memory).toHaveLength(1);
  });
  it('hides expired records, does not count them, and clears them on the next save',async()=>{
    await profile(OWNER_LEDGER);
    for(let i=0;i<64;i++)await insert(OWNER_LEDGER,'k'+i,i?'unixepoch()+3600':'unixepoch()-1');
    expect((await memory('owner')).memory).toHaveLength(63);
    const {status}=await save('owner',note());
    expect(status).toBe(200);
    expect((await memory('owner')).memory).toHaveLength(64);
    expect(await fixture.db.prepare("SELECT 1 FROM pulse_memory WHERE item_id='k0'").first()).toBeNull();
    expect((await save('owner',note('cafes'))).status).toBe(409);
    expect((await save('owner',note('cafes',{itemId:'k1'}))).status).toBe(200);
  });
  it('does not revive a record that expired between review and approval',async()=>{
    await profile(OWNER_LEDGER);await insert(OWNER_LEDGER,'k','unixepoch()+3600');
    const edit=await approve('owner',{...base,...note('cafes',{itemId:'k'})}),used=await approve('owner',{...base,useItem:'k'});
    await fixture.db.prepare('UPDATE pulse_memory SET expires_at=unixepoch()-1').run();
    for(const {request} of [edit,used])expect((await post('owner',request)).status).toBe(409);
    expect((await memory('owner')).memory).toEqual([]);
  });
  it('accepts at most one year, and an approval only for the exact change and session',async()=>{
    const now=Math.floor(Date.now()/1000);
    expect((await approve('owner',{...base,...note('travel',{expiresAt:now+367*86400})})).status).toBe(400);
    const good=await approve('owner',{...base,...note()});
    const swapped={...good.request,change:{...base,...note('cafes')}};
    expect((await post('owner',swapped)).status).toBe(409);
    expect((await post('web',good.request)).status).toBe(409);
    const late={...good.request,proof:{...good.request.proof,expiresAt:now+3000}};
    expect((await post('owner',late)).status).toBe(409);
    expect((await memory('owner')).memory).toEqual([]);
  });
  it('a client session refuses an older reply after a Forget and keeps nothing',async()=>{
    const {web}=fixture.clients();
    await web.read();
    await (await web.review({remember:{value:{type:'trend',topic:'travel'},origin:'explicit',expiresAt:soon()}})).approve();
    const item=(await web.read()).memory[0];
    const twice=await web.review({itemId:item.itemId});
    await twice.approve();
    await expect(twice.approve()).rejects.toThrow();
    expect((await web.read()).memory).toEqual([]);
    expect(web.interest()).toBeNull();
  });
});

describe('merchant groups stay simple',()=>{
  it('never chains, loops or crosses ledgers, and matches width, case and spacing',async()=>{
    const {db}=fixture;
    await saveMerchantAlias(db,OWNER_LEDGER,{alias:'Ｍetro  INC',canonical:'Metro'});
    expect((await readMerchantAliases(db,OWNER_LEDGER)).get('metro inc')).toBe('Metro');
    for(const pair of [['Metro','Metro inc'],['Metro','Other'],['Third','metro INC'],['METRO','metro']])
      await expect(saveMerchantAlias(db,OWNER_LEDGER,{alias:pair[0],canonical:pair[1]})).rejects.toThrow();
    expect(await listMerchantAliases(db,SECOND_LEDGER)).toEqual([]);
    await expect(removeMerchantAlias(db,SECOND_LEDGER,{alias:'metro inc',canonical:'Metro'})).rejects.toThrow();
    await removeMerchantAlias(db,OWNER_LEDGER,{alias:'metro inc',canonical:'Metro'});
    await expect(removeMerchantAlias(db,OWNER_LEDGER,{alias:'metro inc',canonical:'Metro'})).rejects.toThrow();
    expect(await listMerchantAliases(db,OWNER_LEDGER)).toEqual([]);
  });
});
