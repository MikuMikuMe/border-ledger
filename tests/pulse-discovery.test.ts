import {describe,expect,it} from 'vitest';
import {usePulseFixture} from './helpers/pulse-preferences';
import {OWNER_LEDGER} from './helpers/tenants';
import {AskThread} from '../shared/ask-thread';
import {chartSeries} from '../shared/spending-series';
import {readLedgerReport} from '../worker/ledger-reports';
import {getReportWindows} from '../src/domain/reporting';

const fixture=usePulseFixture();

async function insert(id:string,amount:number,category:string,date:string){
  await fixture.db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,
    category,kind,status,source,fingerprint) VALUES (?,'personal','owner-account',?,?,?,'CAD',?,?,'confirmed','manual',?)`)
    .bind(id,date,id,-amount,category,amount<0?'refund':'expense',id).run();
}

async function visit(client:string){
  const month=getReportWindows(new Date())[2];
  const selection={ownerId:'owner',ledgerId:'personal',accountIds:['owner-account'],timeZone:'America/Toronto',
    from:month.start,to:month.end,lens:'confirmed',timeBasis:'accounting_date',transferPolicy:'exclude',
    reportingCurrency:'CAD',filters:{category:null,currency:null}} as const;
  const thread=new AskThread({identity:OWNER_LEDGER,detailsAllowed:false,evidence:{selection,periodKey:'month'}},{
    read:async scope=>chartSeries(await readLedgerReport(fixture.db,OWNER_LEDGER,scope),scope),
    send:async request=>{
      const reply=await fixture.request(client,request);
      expect(reply.status).toBe(200);
      return reply.json();
    },
  },()=>{});
  await thread.open();
  return thread;
}

async function seedInitialLedger(day:string){
  await fixture.db.prepare("DELETE FROM transactions WHERE ledger_id='personal'").run();
  await insert('a-Rail',7000,'Travel',day);
  await insert('b-Stay',3000,'Travel',day);
  await insert('c-Corner',8000,'Groceries',day);
  await insert('d-Refund',-1000,'Groceries',day);
  await insert('e-Market',5000,'Groceries',day);
}

async function expectHiddenDiscovery(client:string){
  const thread=await visit(client);
  try{
    expect(thread.discoveries?.result).toBeUndefined();
    return thread.discoveries?.saved;
  }finally{thread.close();}
}

async function expectUpdatedTravelDiscovery(client:string){
  const thread=await visit(client);
  try{
    const model=thread.discoveries;
    const result=model?.result;
    expect(model?.updated).toBe(true);
    expect(result?.first).toEqual({name:'Travel',amount:14000});
    expect(result?.rows.map(row=>row.id)).toEqual(['a-Rail','b-Stay','c-Corner','d-Refund','e-Market','f-Train']);
  }finally{thread.close();}
}

describe('Pulse discovery happy',()=>{
  it('updates once from actual confirmed ledger rows across web and mobile',async()=>{
    const day=getReportWindows(new Date())[0].end;
    await seedInitialLedger(day);
    const web=await visit('web');
    const model=web.discoveries!;
    await model.choose('question');
    model.reveal();
    expect(model.result?.first).toEqual({name:'Groceries',amount:12000});
    await model.save();
    expect(model.saved?.lastUsedAt).toBeNull();
    web.close();
    await expectHiddenDiscovery('owner');
    await insert('f-Train',4000,'Travel',day);
    await expectUpdatedTravelDiscovery('owner');
    const replay=await expectHiddenDiscovery('web');
    expect(replay?.lastUsedAt).toEqual(expect.any(Number));
  });
  it('syncs only typed visibility and an opaque question checkpoint, then forgets it',async()=>{
    const {web,android}=fixture.clients();
    const expiresAt=Math.floor(Date.now()/1000)+3600;
    await web.read();
    const setting={value:{type:'discoveries',mode:'question'},origin:'explicit',expiresAt} as const;
    const watch='1'.repeat(48);
    const question={value:{type:'question',question:'leader',period:'month',watch},origin:'explicit',expiresAt} as const;
    await (await web.review({remember:setting})).approve();
    await (await web.review({remember:question})).approve();
    const current=await android.read();
    expect(current.memory).toEqual(expect.arrayContaining([expect.objectContaining(setting),expect.objectContaining(question)]));
    const itemId=current.memory.find(item=>item.value.type==='question')!.itemId;
    const once=await android.review({useItem:itemId});
    const other=await web.review({useItem:itemId});
    await once.approve();
    await expect(other.approve()).rejects.toThrow('409');
    await (await android.review({itemId})).approve();
    expect((await web.read()).memory).toMatchObject([setting]);
  });
});
describe('Pulse discovery failure',()=>{
  it('rejects untyped checkpoints, extra private fields and unsupported prompts',async()=>{
    for(const value of [{type:'question',question:'leader',period:'month',watch:'private account'},
      {type:'discoveries',mode:'fact',merchant:'private'},{type:'discoveries',mode:'push'}]){
      const change={kind:'edit',expectedRevision:1,expectedGeneration:0,
        remember:{value,origin:'explicit',expiresAt:Math.floor(Date.now()/1000)+3600}};
      expect((await fixture.request('web',{version:1,operation:'preview',change})).status).toBe(400);
    }
  });
});
