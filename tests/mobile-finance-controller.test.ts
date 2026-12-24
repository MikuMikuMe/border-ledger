import {describe,it,expect,vi} from 'vitest';
import {FinanceController,type FinancePorts} from '../mobile/src/features/finance/FinanceController';
import {report,transaction,stream} from './fixtures/mobile-finance';
const snapshot={schemaVersion:1,snapshotAt:'2026-10-17T12:00:00Z',timeZone:'America/Toronto',accounts:[],transactions:[transaction],recurring:[],reviews:[],report};
function fixture(){
  let listener=()=>{};let removed=0;const reads:unknown[]=[];const writes:unknown[]=[];
  const ports:FinancePorts={ledger:{getSnapshot:async()=>snapshot,refreshSnapshot:async()=>snapshot,readReport:async q=>{reads.push(q);return report;},readTransactions:async q=>{reads.push(q);return {items:[transaction],nextCursor:null,limit:50};},onChanged:cb=>{listener=cb;return {remove:()=>{removed++;}};}},recurring:{readPage:async q=>{reads.push(q);return {items:[stream],nextCursor:null,limit:50,state:'ready',checkedAt:null,sourceUpdatedAt:null,lastError:null,coverageWarnings:[]};},readSummary:async()=>({monthlyByCurrency:[],yearlyByCurrency:[],subscriptionByCurrency:[],actualCostByCurrency:[],upcoming:[],latestPaymentChanges:[],streamCount:1,state:'ready',coverageWarnings:[],checkedAt:null,sourceUpdatedAt:null,lastError:null}),startClassify:async(...args)=>{writes.push(args);return {operationId:args[0],kind:'recurring_classify',status:'completed',updatedAt:'2026-10-17',resultId:null};},onChanged:()=>({remove:()=>{removed++;}})},preferences:{readReporting:async()=>({reportingTimezone:'America/Toronto',weekStart:1,preferredCurrency:'CAD',revision:3,updatedAt:null})},review:{startAnnotate:async(...args)=>{writes.push(args);return {operationId:args[0],kind:'annotate',status:'completed',updatedAt:'2026-10-17',resultId:null};}},session:{readOperations:async()=>[],queryOperation:async()=>null}};
  return {ports,reads,writes,emit:()=>listener(),removed:()=>removed};
}
describe('native screen controller',()=>{
  it('rechecks a rolling Pulse window on return after Toronto midnight, keeping Custom fixed',async()=>{
    const f=fixture();
    let now='2026-10-18T03:58:00Z';
    const c=new FinanceController(f.ports,()=>{},()=>new Date(now));
    c.destination='overview';
    await c.start();
    try{
      const revision=c.report.revision;
      c.setFocused(false);
      now='2026-10-18T03:59:59Z';
      c.setFocused(true);
      expect(c.refreshing).toBe(false);
      c.setFocused(false);
      now='2026-10-18T04:00:00Z';
      c.setFocused(true);
      expect(c.refreshing).toBe(true);
      await c.reload(false);
      expect(c.report.revision).toBe(revision+1);
      expect(f.reads.at(-1)).toMatchObject({startDate:'2026-10-01',endDate:'2026-10-18'});
      await c.setLens({window:'Custom',startDate:'2026-10-01',endDate:'2026-10-17',include:false,source:null});
      c.setFocused(false);
      c.setFocused(true);
      expect(c.refreshing).toBe(false);
    }finally{c.dispose();}
  });

  it('invalidates Pulse on foreground revalidation and retries an offline report on return',async()=>{
    const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
    c.destination='overview';
    await c.start();
    try{
      const revision=c.report.revision;
      c.revalidate();
      expect(c.refreshing).toBe(true);
      await c.reload(false);
      expect(c.report.revision).toBe(revision+1);
      const read=f.ports.ledger.readReport;
      f.ports.ledger.readReport=async()=>{throw {code:'offline'};};
      await c.reload();
      expect(c.report.current().phase).toBe('offline');
      c.setFocused(false);
      f.ports.ledger.readReport=read;
      c.setFocused(true);
      expect(c.refreshing).toBe(true);
      await c.reload(false);
      expect(c.report.revision).toBe(revision+2);
    }finally{c.dispose();}
  });

  it('lets Pulse own the comparison without a second legacy summary on each refresh',async()=>{
    const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
    c.destination='overview';
    await c.start();
    f.reads.length=0;
    await Promise.all([c.reload(),c.reload()]);
    expect(f.reads).toEqual([expect.objectContaining({startDate:'2026-10-01',endDate:'2026-10-17'})]);
    expect(c.report.current().data).toBe(report);
    c.dispose();
  });
  it('coalesces two pulls and a native snapshot echo, then revalidates a change during the Activity read',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);
    c.destination='activity';await c.start();f.reads.length=0;
    let refreshes=0,reads=0,release=()=>{},entered=()=>{};
    const waiting=new Promise<void>(resolve=>{entered=resolve;});
    const hold=new Promise<void>(resolve=>{release=resolve;});
    f.ports.ledger.refreshSnapshot=async()=>{refreshes++;f.emit();return snapshot;};
    f.ports.ledger.readTransactions=async query=>{
      const revision=++reads;
      if(revision===1){entered();await hold;}
      return {items:[{...transaction,id:'fresh',revision}],nextCursor:null,limit:query.limit};
    };
    const first=c.reload(),second=c.reload();await waiting;
    expect(refreshes).toBe(1);expect(reads).toBe(1);
    f.emit();f.emit();release();await Promise.all([first,second]);
    expect(refreshes).toBe(1);expect(reads).toBe(2);
    expect(c.activity.current().data?.items[0]).toMatchObject({id:'fresh',revision:2});
    expect(f.reads).toEqual([]);c.dispose();
  });
  it('clears every private finance surface when snapshot revalidation loses its owner',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();
    expect(c.report.current().data).toBeTruthy();expect(c.activityFacetRows.length).toBeGreaterThan(0);
    f.ports.ledger.refreshSnapshot=async()=>{throw {code:'unauthorized'};};
    await c.reload();
    for(const resource of [c.snapshot,c.report,c.previousReport,c.activity,c.recurring])expect(resource.current()).toMatchObject({phase:'locked',data:null});
    expect(c.activityFacetRows).toEqual([]);c.dispose();
  });
  it('advances report evidence after successful external refresh even when the report object and asOf are unchanged',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);c.destination='overview';await c.start();
    const first=c.report.revision;c.setFocused(false);f.emit();f.emit();
    await Promise.resolve();expect(c.report.revision).toBe(first);
    c.setFocused(true);await c.reload(false);
    expect(c.report.revision).toBe(first+1);
    f.ports.ledger.readReport=async()=>{throw {code:'offline'};};await c.reload();
    expect(c.report.revision).toBe(first+1);expect(c.report.current().phase).toBe('offline');c.dispose();
  });
  it('ignores a delayed detail lookup after the owner cache is locked',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);
    let finish!:(page:{items:typeof transaction[];nextCursor:null;limit:number})=>void;
    f.ports.ledger.readTransactions=()=>new Promise(resolve=>{finish=resolve;});
    const lookup=c.refreshTransaction(transaction.id);c.lock();
    finish({items:[transaction],nextCursor:null,limit:50});
    expect(await lookup).toBeNull();expect(c.activityFacetRows).toEqual([]);c.dispose();
  });
  it('shares native reads for duplicate in-flight report and Activity lenses',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);
    let reportCalls=0,activityCalls=0,release=()=>{};
    const waiting=new Promise<void>(resolve=>{release=resolve;});
    f.ports.ledger.readReport=async()=>{reportCalls++;await waiting;return report;};
    f.ports.ledger.readTransactions=async()=>{activityCalls++;await waiting;return {items:[transaction],limit:50,nextCursor:null};};
    const all=Promise.all([c.loadReport(),c.loadReport(),c.loadActivity(),c.loadActivity()]);
    release();await all;
    expect(reportCalls).toBe(2);expect(activityCalls).toBe(1);c.dispose();
  });
  it('refreshes a missing snapshot on startup so existing accounts are available',async()=>{
    const f=fixture();
    f.ports.ledger.getSnapshot=async()=>null;
    f.ports.ledger.refreshSnapshot=async()=>({...snapshot,accounts:[{id:'boc',displayName:'Bank of China',institution:'Bank of China',instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null}]});
    const c=new FinanceController(f.ports);await c.start();
    expect(c.snapshot.current().data?.accounts.map(account=>account.id)).toEqual(['boc']);c.dispose();
  });
  it('retains cached accounts when a startup refresh is offline',async()=>{
    const f=fixture(),cached={...snapshot,accounts:[{id:'boc',displayName:'Bank of China',institution:null,instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null}]};
    f.ports.ledger.getSnapshot=async()=>cached;f.ports.ledger.refreshSnapshot=async()=>{throw {code:'offline'};};
    const c=new FinanceController(f.ports);await c.start();
    expect(c.snapshot.current()).toMatchObject({phase:'offline',data:{accounts:[{id:'boc'}]}});c.dispose();
  });
  it('loads native preferences, snapshot and full-window report with the saved reporting currency',async()=>{
    const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
    await c.start();expect(c.report.current().data).toEqual(report);
    expect(f.reads).toContainEqual({startDate:'2026-10-01',endDate:'2026-10-17',timeZone:'America/Toronto',currency:null,reportingCurrency:'CAD',includeProvisional:false});
    c.dispose();expect(f.removed()).toBe(2);
  });
  it('requests the chosen custom dates and the equally long preceding period',async()=>{
    const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
    await c.setLens({window:'Custom',startDate:'2026-02-27',endDate:'2026-03-02',include:false,source:null});
    expect(f.reads).toContainEqual(expect.objectContaining({startDate:'2026-02-27',endDate:'2026-03-02'}));
    expect(f.reads).toContainEqual(expect.objectContaining({startDate:'2026-02-23',endDate:'2026-02-26'}));
    c.dispose();
  });
  it('loads a separate equal-length preceding report and clears it on failure',async()=>{
    const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
    await c.start();
    expect(f.reads).toContainEqual({startDate:'2026-09-14',endDate:'2026-09-30',timeZone:'America/Toronto',currency:null,reportingCurrency:'CAD',includeProvisional:false});
    f.ports.ledger.readReport=async query=>{if(query.startDate==='2026-09-14')throw {code:'offline'};return report;};
    await c.loadReport();await new Promise(resolve=>setTimeout(resolve,0));
    expect(c.previousReport.current()).toMatchObject({phase:'offline',data:null});
    expect(c.report.current().phase).toBe('ready');c.dispose();
  });
  it('ignores a stale lens target and uses the saved reporting currency for both periods',async()=>{
    const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
    await c.setLens({window:'Month',include:false,source:null});
    expect(f.reads).toContainEqual(expect.objectContaining({reportingCurrency:'CAD',startDate:'2026-10-01',endDate:'2026-10-17'}));
    expect(f.reads).toContainEqual(expect.objectContaining({reportingCurrency:'CAD',startDate:'2026-09-14',endDate:'2026-09-30'}));
    c.dispose();
  });
  it('sends every Activity filter to the server, resets cursor and retains cached rows offline',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();
    await c.filterActivity({query:'Cafe',currency:'CAD',category:'Food',status:'confirmed',source:'plaid'});
    expect(f.reads.at(-1)).toEqual({cursor:null,limit:50,query:'Cafe',currency:'CAD',category:'Food',status:'confirmed',source:'plaid'});
    f.ports.ledger.readTransactions=async()=>{throw {code:'offline'};};await c.loadActivity();
    expect(c.activity.current()).toMatchObject({phase:'offline',data:{items:[transaction]}});c.dispose();
  });
  it('retains inclusive Activity dates through pagination and clears dates from the first page',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);
    const read=vi.fn(async()=>({items:[transaction],nextCursor:'next',limit:50}));
    f.ports.ledger.readTransactions=read;
    const filters={query:'Cafe',category:'Food',from:'2026-03-08',to:'2026-11-01'};
    await c.filterActivity(filters);await c.loadActivity(true);
    expect(read).toHaveBeenNthCalledWith(1,expect.objectContaining({...filters,cursor:null}));
    expect(read).toHaveBeenNthCalledWith(2,expect.objectContaining({...filters,cursor:'next'}));
    await c.filterActivity({...filters,from:null,to:null});
    expect(read).toHaveBeenLastCalledWith({query:'Cafe',category:'Food',cursor:null,limit:50,currency:null,status:null,source:null});
    c.dispose();
  });
  it('retains the account across pages and removes it on lock, even with an older unfiltered service',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);
    const filter={accountId:'fixture_account',category:'Food',from:'2026-10-01',to:'2026-10-31'};
    f.ports.ledger.readTransactions=async q=>{
      f.reads.push(q);
      return {items:q.cursor?[transaction]:[{...transaction,id:'other',accountId:'other'},{...transaction,id:'legacy',accountId:null}],nextCursor:q.cursor?null:'next',limit:50};
    };
    await c.filterActivity(filter);
    expect(f.reads.at(-1)).toMatchObject({...filter,cursor:null});
    expect(c.activity.current().data).toMatchObject({items:[],nextCursor:'next'});
    await c.loadActivity(true);
    expect(f.reads.at(-1)).toMatchObject({...filter,cursor:'next'});
    expect(c.activity.current().data?.items).toEqual([transaction]);
    await c.filterActivity({...filter,accountId:'other'});
    expect(f.reads.at(-1)).toMatchObject({accountId:'other',cursor:null});
    expect(c.activity.current().data?.items.map(row=>row.id)).toEqual(['other']);
    c.lock();expect(c.activityFilters.accountId).toBeUndefined();c.dispose();
  });
  it('refreshes the loaded Activity depth and includes a restored record once',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);
    const existing=Array.from({length:60},(_,index)=>({...transaction,id:`activity-${index}`}));
    const restored={...transaction,id:'restored',revision:4};
    let serverRows=existing;
    f.ports.ledger.readTransactions=async query=>{
      const offset=Number(query.cursor??0),next=offset+query.limit;
      if(query.category!=='Food')throw new Error('Expected the Activity category filter');
      return {items:serverRows.slice(offset,next),nextCursor:next<serverRows.length?String(next):null,limit:query.limit};
    };
    await c.filterActivity({category:'Food'});await c.loadActivity(true);
    expect(c.activity.current().data?.items).toHaveLength(60);
    serverRows=[restored,...existing];await c.reload();
    expect(c.activity.current().data?.items.map(row=>row.id)).toEqual(['restored',...existing.map(row=>row.id)]);
    c.dispose();
  });
  it('submits the displayed revision exactly once and refreshes after a completed annotation',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();
    await c.annotate('fixture_write',transaction,{category:'Food',note:'Draft'});
    expect(f.writes).toEqual([['fixture_write',{transactionId:'fixture_tx',expectedRevision:3,category:'Food',note:'Draft'}]]);
    expect(c.mutation.current().status).toBe('completed');c.dispose();
  });
  it('preserves a long selected category when saving an annotation',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();
    const category='Long category '.repeat(8);
    await c.annotate('long_category',transaction,{category,note:'Note'});
    expect(f.writes).toEqual([['long_category',expect.objectContaining({category})]]);c.dispose();
  });
  it('classifies with the selected revision and never changes posted-cost math locally',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();await c.loadRecurring();
    await c.classify('fixture_write',stream,'excluded');
    expect(f.writes).toEqual([['fixture_write','fixture_stream',4,'excluded']]);
    expect(c.recurring.current().data?.summary?.actualCostByCurrency).toEqual([]);c.dispose();
  });
  it('preserves the Compose recurring summary year-back and next-30-days window',async()=>{
    const f=fixture();let dates:unknown;
    f.ports.recurring.readSummary=async(...args)=>{dates=args;return {monthlyByCurrency:[],yearlyByCurrency:[],subscriptionByCurrency:[],actualCostByCurrency:[],upcoming:[],latestPaymentChanges:[],streamCount:0,state:'empty',coverageWarnings:[],checkedAt:null,sourceUpdatedAt:null,lastError:null};};
    const c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));await c.start();await c.loadRecurring();
    expect(dates).toEqual(['2025-10-17','2026-11-16']);c.dispose();
  });
  it('does not let cached-row seeding overwrite a newer Activity filter request',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.snapshot.load(f.ports.ledger.getSnapshot);
    let finish!:(v:any)=>void;
    f.ports.ledger.readTransactions=q=>q.query==='new'?Promise.resolve({items:[{...transaction,id:'new'}],nextCursor:null,limit:50}):new Promise(resolve=>{finish=resolve;});
    const initial=c.loadActivity();await c.filterActivity({query:'new'});finish({items:[transaction],nextCursor:null,limit:50});await initial;
    expect(c.activity.current().data?.items.map(t=>t.id)).toEqual(['new']);c.dispose();
  });
  it('retains highest Activity revisions across full refresh and filter resets with new membership/order',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();
    f.ports.ledger.readTransactions=async()=>({items:[{...transaction,id:'later',revision:7,note:'new'}, {...transaction,revision:6,note:'newest'}],nextCursor:null,limit:50});
    await c.loadActivity();
    f.ports.ledger.readTransactions=async()=>({items:[{...transaction,revision:2,note:'old'}, {...transaction,id:'next',revision:1}],nextCursor:'new_cursor',limit:50});
    await c.filterActivity({currency:'CAD'});
    expect(c.activity.current().data).toMatchObject({items:[{id:'fixture_tx',revision:6,note:'newest'},{id:'next',revision:1}],nextCursor:'new_cursor'});
    f.ports.ledger.readTransactions=async()=>({items:[{...transaction,id:'later',revision:3,note:'old'}],nextCursor:null,limit:50});
    await c.loadActivity();expect(c.activity.current().data?.items).toEqual([{...transaction,id:'later',revision:7,note:'new'}]);c.dispose();
  });
  it('retains highest recurring revisions across full refresh and filter resets with new membership/order',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();await c.loadRecurring();
    const page=(items:typeof stream[])=>({items,nextCursor:null,limit:50,state:'ready',checkedAt:null,sourceUpdatedAt:null,lastError:null,coverageWarnings:[]});
    f.ports.recurring.readPage=async()=>page([{...stream,id:'later',revision:7,classification:'bill'},{...stream,revision:6,classification:'excluded'}]);
    await c.loadRecurring();
    f.ports.recurring.readPage=async()=>page([{...stream,revision:2},{...stream,id:'next',revision:1}]);
    await c.filterRecurring({currency:'CAD'});
    expect(c.recurring.current().data?.page.items).toMatchObject([{id:'fixture_stream',revision:6,classification:'excluded'},{id:'next',revision:1}]);
    f.ports.recurring.readPage=async()=>page([{...stream,id:'later',revision:3}]);
    await c.loadRecurring();expect(c.recurring.current().data?.page.items).toEqual([{...stream,id:'later',revision:7,classification:'bill'}]);c.dispose();
  });
  it('retains unfiltered Activity facet rows while a filtered page is loading and after reset',async()=>{
    const f=fixture(),cny={...transaction,id:'cny',currency:'CNY',category:'Travel',status:'provisional',sourceLabel:'capture'};
    f.ports.ledger.readTransactions=async()=>({items:[transaction,cny],nextCursor:null,limit:50});
    const c=new FinanceController(f.ports);await c.start();let finish!:(value:any)=>void;
    f.ports.ledger.readTransactions=()=>new Promise(resolve=>{finish=resolve;});
    const pending=c.filterActivity({currency:'CAD'});
    expect(c.activity.current().data).toBeNull();
    expect(c.activityFacetRows).toEqual([transaction,cny]);
    finish({items:[transaction],nextCursor:null,limit:50});await pending;
    expect(c.activityFacetRows).toEqual([transaction,cny]);
    f.ports.ledger.readTransactions=async()=>({items:[],nextCursor:null,limit:50});await c.filterActivity({});
    expect(c.activityFacetRows).toEqual([transaction,cny]);
    f.ports.ledger.readTransactions=async()=>{throw {code:'unauthorized'};};await c.loadActivity();
    expect(c.activityFacetRows).toEqual([]);c.dispose();
  });
});
  it('refreshes a category-cleaned transaction by ID and keeps its higher revision',async()=>{
    const f=fixture(),c=new FinanceController(f.ports);await c.start();
    const updated={...transaction,category:'Dining',revision:4};
    f.ports.ledger.readTransactions=async query=>({items:query.query===transaction.id?[updated]:[],nextCursor:null,limit:query.limit});
    const refreshed=await c.refreshTransaction(transaction.id);
    expect(refreshed).toMatchObject({id:transaction.id,category:'Dining',revision:4});
    expect(c.activityFacetRows.find(row=>row.id===transaction.id)).toMatchObject({category:'Dining',revision:4});
    c.dispose();
  });

  it('finds an exact long transaction ID after a page of partial matches',async()=>{
    const f=fixture(),controller=new FinanceController(f.ports);await controller.start();
    const id='a'.repeat(160),target={...transaction,id,revision:9},queries:unknown[]=[];
    f.ports.ledger.readTransactions=async query=>{queries.push(query);return query.cursor?{items:[target],nextCursor:null,limit:query.limit}:{items:[{...transaction,id:'partial'}],nextCursor:'next-page',limit:query.limit};};
    expect(await controller.refreshTransaction(id)).toMatchObject({id,revision:9});
    expect(queries).toHaveLength(2);expect(queries[0]).toMatchObject({query:id,limit:100,cursor:null});expect(queries[1]).toMatchObject({query:id,cursor:'next-page'});
    controller.dispose();
  });

it('reloadNow escapes a hung snapshot refresh and the old flight cannot overwrite it',async()=>{
  const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
  c.destination='overview';await c.start();
  const staleReport={...report,reviewCount:99};
  let hung!: (value:typeof snapshot)=>void,entered!:()=>void,refreshes=0;
  const waiting=new Promise<void>(resolve=>{entered=resolve;});
  f.ports.ledger.refreshSnapshot=async()=>{
    refreshes++;
    if(refreshes===1){entered();return new Promise(s=>{hung=s;});}
    return {...snapshot,report:staleReport};
  };
  const first=c.reload();await waiting;
  const forced=c.reloadNow();await forced;
  expect(c.report.revision).toBeGreaterThan(1);
  expect(c.snapshot.current().data?.report).toBe(staleReport);
  expect(c.refreshing).toBe(false);
  hung({...snapshot,report:{...report,reviewCount:123}});
  await first;await Promise.resolve();await Promise.resolve();
  expect(c.snapshot.current().data?.report).toBe(staleReport);
  expect(c.refreshing).toBe(false);
  f.ports.ledger.getSnapshot=async()=>({...snapshot,report:staleReport});
  await c.reload(false);
  expect(c.snapshot.current().data?.report).toBe(staleReport);
  c.dispose();
});
it('a superseded hung snapshot flight never loads the destination after its late resolve',async()=>{
  const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
  c.destination='overview';await c.start();
  const freshReport={...report,reviewCount:7};
  let hung!: (value:typeof snapshot)=>void,entered!:()=>void,refreshes=0,reportReads=0,transactionReads=0;
  const waiting=new Promise<void>(resolve=>{entered=resolve;});
  f.ports.ledger.refreshSnapshot=async()=>{
    refreshes++;
    if(refreshes===1){entered();return new Promise(s=>{hung=s;});}
    return snapshot;
  };
  f.ports.ledger.readReport=async()=>{reportReads++;return freshReport;};
  f.ports.ledger.readTransactions=async query=>{transactionReads++;return {items:[transaction],nextCursor:null,limit:query.limit};};
  const first=c.reload();await waiting;
  const revisionBefore=c.report.revision;
  await c.reloadNow();
  expect(c.refreshing).toBe(false);
  const settledRevision=c.report.revision;
  expect(settledRevision).toBe(revisionBefore+1);
  expect(c.report.current().data).toBe(freshReport);
  const afterForced={refreshes,reportReads,transactionReads};
  hung({...snapshot,report:{...report,reviewCount:99}});await first;await Promise.resolve();await Promise.resolve();
  expect({refreshes,reportReads,transactionReads}).toEqual(afterForced);
  expect(c.report.revision).toBe(settledRevision);
  expect(c.report.current().data).toBe(freshReport);
  expect(c.refreshing).toBe(false);
  c.dispose();
});
it('coalesces a repeated no-chart pull within 2 s and re-forces after it',async()=>{
  const realNow=Date.now;let clock=realNow();
  const now=vi.spyOn(Date,'now').mockImplementation(()=>clock);
  try{
    const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
    c.destination='overview';await c.start();
    let hung!: (value:typeof snapshot)=>void,entered!:()=>void,refreshes=0;
    const waiting=new Promise<void>(resolve=>{entered=resolve;});
    f.ports.ledger.refreshSnapshot=async()=>{
      refreshes++;
      if(refreshes===1){entered();return new Promise(s=>{hung=s;});}
      return snapshot;
    };
    const first=c.reload();await waiting;
    const forced=c.reloadNow();
    expect(c.reloadNow()).toBe(forced);
    await Promise.resolve();
    expect(refreshes).toBe(2);
    await forced;
    expect(c.refreshing).toBe(false);
    expect(refreshes).toBe(2);
    clock+=2100;
    const later=c.reloadNow();
    await Promise.resolve();
    expect(refreshes).toBe(3);
    await later;
    expect(c.refreshing).toBe(false);
    expect(refreshes).toBe(3);
    hung(snapshot);await first;await Promise.resolve();await Promise.resolve();
    expect(refreshes).toBe(3);
    expect(c.refreshing).toBe(false);
    c.dispose();
  }finally{now.mockRestore();}
});
it('reloadNow escapes a hung readReport and does not poison the read dedupe',async()=>{
  const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
  c.destination='overview';await c.start();
  const fresh={...report,reviewCount:7},stale={...report,reviewCount:42};
  let hung!: (value:typeof fresh)=>void,entered!:()=>void,calls=0;
  const waiting=new Promise<void>(resolve=>{entered=resolve;});
  f.ports.ledger.readReport=async()=>{
    calls++;
    if(calls===1){entered();return new Promise(r=>{hung=r;});}
    return fresh;
  };
  const first=c.reload();await waiting;
  await c.reloadNow();
  expect(c.report.current().data).toBe(fresh);
  hung(stale);await first;await Promise.resolve();await Promise.resolve();
  expect(c.report.current().data).toBe(fresh);
  expect(c.refreshing).toBe(false);
  calls=0;
  f.ports.ledger.readReport=async()=>{calls++;return fresh;};
  await c.reload(false);
  expect(calls).toBeGreaterThan(0);expect(c.report.current().data).toBe(fresh);
  c.dispose();
});
it('keeps refreshing true until the reloadNow flight settles if the old flight ends first',async()=>{
  const f=fixture(),c=new FinanceController(f.ports,()=>{},()=>new Date('2026-10-17T12:00:00Z'));
  c.destination='overview';await c.start();
  let hung!:()=>void,release!:()=>void,entered!:()=>void,phase=0;
  const waiting=new Promise<void>(resolve=>{entered=resolve;});
  f.ports.ledger.refreshSnapshot=async()=>{
    phase++;
    if(phase===1){entered();await new Promise<void>(resolve=>{hung=resolve;});return snapshot;}
    await new Promise<void>(resolve=>{release=resolve;});return snapshot;
  };
  const first=c.reload();await waiting;
  const forced=c.reloadNow();
  hung();await first;
  expect(c.refreshing).toBe(true);
  release();await forced;
  expect(c.refreshing).toBe(false);
  c.dispose();
});
it('coalesces synchronous resource notifications and drops queued updates on disposal',async()=>{

  const f=fixture();
  let renders=0;
  const controller=new FinanceController(f.ports,()=>{renders++;});
  controller.snapshot.seed(snapshot);
  controller.report.seed(report);
  controller.previousReport.seed(report);
  await Promise.resolve();
  expect(renders).toBe(1);
  controller.report.reset();
  controller.dispose();
  await Promise.resolve();
  expect(renders).toBe(1);
});
