import type {Snapshot,ActivityQuery,Report,ReportQuery,Reporting,Transactions,Transaction,Stream,Lens,RecurringData,FinancePorts,Page,Summary} from './contracts';
export type {FinancePorts} from './contracts';
import {matchesAccount,mergeRows,MutationGate,previousReportQuery,reloading,reportQuery,Resource,usable,type LoadState} from './model';
import {reportingDateForInstant} from '../../../../src/domain/alert-lifecycle';
const PAGE_SIZE=50;
function readOnce<T>(pending:Map<string,Promise<T>>,key:string,read:()=>Promise<T>):Promise<T>{
  const existing=pending.get(key);
  if(existing)return existing;
  let request!:Promise<T>;
  request=read().finally(()=>{if(pending.get(key)===request)pending.delete(key);});
  pending.set(key,request);return request;
}
// The page controls membership/order; previously observed higher revisions
// control the value for IDs that reappear on refresh or under another filter.
function rememberRows<T extends {id:string;revision:number}>(known:Map<string,T>,rows:T[]):T[] {
  rows.forEach(row=>{if(!known.has(row.id)||known.get(row.id)!.revision<=row.revision)known.set(row.id,row);});
  return rows.map(row=>known.get(row.id)!);
}
// The next page is read from the cursor on screen. Pressed during a reload, it starts after that reload has finished.
function nextPageBlocked<T extends {nextCursor:string|null}>(state:LoadState<T>,more:boolean){
  return more&&(!usable(state)||!state.data?.nextCursor);
}
function recurringPaginationBlocked(state:LoadState<RecurringData>,more:boolean){
  return more&&(!usable(state)||!state.data?.page.nextCursor);
}
function activityQuery(filters:Partial<ActivityQuery>,cursor:string|null):ActivityQuery {
  return {cursor,limit:PAGE_SIZE,...(filters.accountId!=null?{accountId:filters.accountId}:{}),query:filters.query||null,currency:filters.currency??null,status:filters.status??null,source:filters.source??null,category:filters.category??null,...(filters.from&&filters.to?{from:filters.from,to:filters.to}:{})};
}
function recurringQuery(filters:{currency?:string|null;classification?:string|null},cursor:string|null){
  return {cursor,limit:PAGE_SIZE,currency:filters.currency??null,classification:filters.classification??null};
}
type ActivityLoad={more:boolean;reset:boolean};
function shouldSeedActivity(state:LoadState<Transactions>,load:ActivityLoad,snapshot:Snapshot|null){return !load.more&&!load.reset&&!state.data&&Boolean(snapshot);}
function annotationBlocked(draftCategory:string,mutationStatus:string){return !draftCategory.trim()||mutationStatus==='revision_conflict';}
function mutationRevisionConflict(mutationStatus:string){return mutationStatus==='revision_conflict';}
function mutationStopped(disposed:boolean,mutationStatus:string,current:LoadState<unknown>){
  if(disposed)return true;
  if(mutationRevisionConflict(mutationStatus))return true;
  return !usable(current);
}
function newestRevision<T extends {id:string;revision:number}>(cache:Map<string,T>,item:T):T{
  const latest=cache.get(item.id);
  return latest&&latest.revision>=item.revision?latest:item;
}
function activityFiltersEmpty(filters:Partial<ActivityQuery>){return !Object.values(filters).some(Boolean);}
function completedMutationStopped(disposed:boolean,mutationStatus:string){return disposed||mutationStatus!=='completed';}
function activityLoadedCount(current:LoadState<Transactions>,load:ActivityLoad){return load.more||load.reset?0:current.data?.items.length??0;}
function shouldSeedFromSnapshot(request:{filters:Partial<ActivityQuery>;state:LoadState<Transactions>;load:ActivityLoad;snapshot:Snapshot|null}){
  if(!activityFiltersEmpty(request.filters))return false;
  return shouldSeedActivity(request.state,request.load,request.snapshot);
}
function seedActivityRows(transactions:Map<string,Transaction>,snapshot:Snapshot){return {items:rememberRows(transactions,snapshot.transactions),nextCursor:null,limit:PAGE_SIZE};}
function recurringRange(now:Date){
  const today=reportQuery({window:'Today',now,preferences:{reportingTimezone:'America/Toronto',weekStart:1,preferredCurrency:null,revision:0,updatedAt:null},includeProvisional:false,currency:null,reportingCurrency:null}).endDate;
  const start=new Date(`${today}T12:00:00Z`),end=new Date(start),month=start.getUTCMonth();
  start.setUTCFullYear(start.getUTCFullYear()-1);if(start.getUTCMonth()!==month)start.setUTCDate(0);end.setUTCDate(end.getUTCDate()+30);
  return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)};
}
function mergeSummary(summary:Summary,streams:Map<string,Stream>):Summary {
  return {...summary,upcoming:summary.upcoming.map(item=>({...item,stream:streams.get(item.stream.id)!})),latestPaymentChanges:rememberRows(streams,summary.latestPaymentChanges)};
}
export class FinanceController {
  readonly snapshot:Resource<Snapshot|null>;readonly report:Resource<Report>;readonly previousReport:Resource<Report>;readonly activity:Resource<Transactions>;readonly recurring:Resource<RecurringData>;readonly mutation:MutationGate;
  lens:Lens={window:'Month',include:false,source:null};
  activityFilters:Partial<ActivityQuery>={};recurringFilters:{currency?:string|null;classification?:string|null}={};
  private reportSequence=0;private subscriptions:{remove():void}[]=[];private disposed=false;
  private transactions=new Map<string,Transaction>();private streams=new Map<string,Stream>();
  private reportReads=new Map<string,Promise<Report>>();
  private transactionReads=new Map<string,Promise<Transactions>>();
  private preferenceReads=new Map<string,Promise<Reporting>>();
  private changeScheduled=false;
  private notifyChanged=()=>{
    if(this.changeScheduled)return;
    this.changeScheduled=true;
    Promise.resolve().then(()=>{
      this.changeScheduled=false;
      if(!this.disposed)this.changed();
    });
  };
  private readReport(query:ReportQuery){
    return readOnce(this.reportReads,JSON.stringify(query),()=>this.ports.ledger.readReport(query));
  }
  get activityFacetRows():Transaction[]{return [...this.transactions.values()];}
  constructor(private ports:FinancePorts,private changed:()=>void=()=>{},private now:()=>Date=()=>new Date()) {
    this.snapshot=new Resource(this.notifyChanged);this.report=new Resource(this.notifyChanged);this.previousReport=new Resource(this.notifyChanged);this.activity=new Resource(this.notifyChanged);this.recurring=new Resource(this.notifyChanged);this.mutation=new MutationGate(this.notifyChanged);
  }
  destination:'overview'|'activity'|'recurring'|'all'='all';
  private reloadFlight:Promise<void>|null=null;
  private flight=0;
  private forcedAt=0;
  private readingViews=false;
  private snapshotRefresh=false;
  private needsSnapshotRefresh=false;
  get refreshing(){return this.reloadFlight!==null;}
  private pendingChange=false;

  private focused=true;
  private hiddenChange=false;
  private reportNeedsRefresh(){
    if(this.destination!=='overview')return false;
    const {phase,data}=this.report.current();
    if(phase!=='ready')return phase==='offline'||phase==='error';
    if(this.lens.window==='Custom'||!data?.timeZone)return false;
    try{return data.to!==reportingDateForInstant(this.now().toISOString(),data.timeZone);}
    catch{return true;}
  }
  setFocused(focused:boolean){
    this.focused=focused;
    if(!focused)return;
    if(this.hiddenChange||this.reportNeedsRefresh()){this.hiddenChange=false;this.revalidate();}
  }
  revalidate(){
    if(!this.focused){this.hiddenChange=true;return;}
    if(this.reloadFlight){this.pendingChange=this.readingViews;return;}
    void this.reload(false);
  }
  async start() {
    this.subscriptions=[
      this.ports.ledger.onChanged(()=>this.revalidate()),
      this.ports.recurring.onChanged(()=>{if(this.destination==='recurring')this.revalidate();}),
    ];
    await Promise.all([this.recover(),this.snapshot.load(()=>this.ports.ledger.getSnapshot())]);
    if(!this.disposed)await this.reload();
  }
  async recover(){await this.mutation.recover((offset,limit)=>this.ports.session.readOperations(offset,limit));}
  reload(refresh=true) {
    if(this.reloadFlight){
      if(refresh&&!this.snapshotRefresh)this.needsSnapshotRefresh=true;
      return this.reloadFlight;
    }
    this.snapshotRefresh=refresh;
    return this.startFlight(refresh||this.needsSnapshotRefresh);
  }
  reloadNow() {
    if(this.reloadFlight){
      if(this.forcedAt!==0&&Date.now()-this.forcedAt<2000)return this.reloadFlight;
      this.reportReads.clear();this.preferenceReads.clear();this.transactionReads.clear();
      this.pendingChange=false;this.needsSnapshotRefresh=false;
    }
    this.snapshotRefresh=true;
    return this.startFlight(true,true);
  }
  private startFlight(refresh:boolean,forced=false) {
    const id=++this.flight;
    this.forcedAt=forced?Date.now():0;
    let flight!:Promise<void>;
    flight=Promise.resolve().then(()=>this.refreshViews(refresh,{id})).finally(()=>{
      if(this.reloadFlight===flight){this.reloadFlight=null;this.forcedAt=0;}
      this.notifyChanged();
    });
    this.reloadFlight=flight;
    this.notifyChanged();
    return flight;
  }
  private flightLive(flight:{id:number}){return !this.disposed&&this.flight===flight.id;}
  private async refreshViews(refresh:boolean,flight:{id:number}) {
    do {
      if(!this.flightLive(flight))return;
      this.pendingChange=false;this.needsSnapshotRefresh=false;this.snapshotRefresh=refresh;
      await this.snapshot.load(()=>refresh?this.ports.ledger.refreshSnapshot():this.ports.ledger.getSnapshot());
      if(!this.flightLive(flight))return;
      if(this.snapshot.current().phase==='locked'){
        this.lock();
        return;
      }
      this.readingViews=true;
      try{await this.loadDestination();}finally{this.readingViews=false;}
      if(!this.flightLive(flight))return;
      refresh=this.needsSnapshotRefresh;
    }while(this.pendingChange||refresh);
  }
  lock=()=>{
    this.reportSequence++;
    this.activityFilters={...this.activityFilters,accountId:undefined};
    this.transactions=new Map();this.streams=new Map();
    this.reportReads=new Map();this.transactionReads=new Map();this.preferenceReads=new Map();
    for(const resource of [this.snapshot,this.activity,this.report,this.previousReport,this.recurring])resource.lock();
  }
  async loadDestination() {
    switch(this.destination){
      case 'overview':await this.loadReport();break;
      case 'activity':await this.loadActivity();break;
      case 'recurring':await this.loadRecurring();break;
      default:await Promise.all([this.loadReport(),this.loadActivity()]);
    }
  }
  private loadPreviousReport(query:ReportQuery,sequence:number) {
    // Pulse compares dated evidence in HomeOutlet. Only the combined legacy view needs both summaries.
    if(this.destination!=='all')return;
    if(sequence!==this.reportSequence||this.disposed)return;
    void this.previousReport.load(()=>this.readReport(previousReportQuery(query)),false);
  }
  async loadReport(reset=false) {
    const sequence=++this.reportSequence,lens={...this.lens},now=this.now();
    await this.report.load(async()=>{
      const preferences=await readOnce(this.preferenceReads,'reporting',()=>this.ports.preferences.readReporting());
      const query=reportQuery({window:lens.window==='Custom'?'Month':lens.window,now,preferences,includeProvisional:lens.include,currency:lens.source,reportingCurrency:preferences.preferredCurrency});
      if(lens.window==='Custom'){query.startDate=lens.startDate;query.endDate=lens.endDate;}
      this.loadPreviousReport(query,sequence);
      return this.readReport(query);
    },!reset);
    if(this.report.current().phase==='locked')this.lock();
  }
  async setLens(lens:Lens){this.lens=lens;this.changed();await this.loadReport(true);}
  async loadActivity(more=false,reset=false) {
    if(more&&reloading(this.activity.current()))await this.activity.whenSettled();
    const current=this.activity.current();if(nextPageBlocked(current,more))return;
    const previous=more?current.data:null,query=activityQuery(this.activityFilters,previous?.nextCursor??null);
    const load={more,reset};
    const loadedCount=activityLoadedCount(current,load);
    // The cached owner snapshot is the offline fallback, never a fabricated feed.
    const snapshot=this.snapshot.current().data;
    if(shouldSeedFromSnapshot({filters:this.activityFilters,state:current,load,snapshot}))this.activity.seed(seedActivityRows(this.transactions,snapshot!));
    await this.activity.load(()=>this.readActivityWindow(query,previous,loadedCount),!reset);
    if(this.activity.current().phase==='locked')this.lock();
  }
  async filterActivity(filters:Partial<ActivityQuery>){this.activityFilters=filters;await this.loadActivity(false,true);}
  async loadRecurring(more=false,reset=false) {
    if(more&&reloading(this.recurring.current()))await this.recurring.whenSettled();
    const current=this.recurring.current();if(recurringPaginationBlocked(current,more))return;
    const previous=more?current.data:null,query=recurringQuery(this.recurringFilters,previous?.page.nextCursor??null);
    await this.recurring.load(()=>this.readRecurringPage(query,previous),!reset);
    if(this.recurring.current().phase==='locked')this.lock();
  }
  async filterRecurring(filters:{currency?:string|null;classification?:string|null}){this.recurringFilters=filters;await this.loadRecurring(false,true);}
  async annotate(id:string,transaction:Transaction,draft:{category:string;note:string}) {
    if(annotationBlocked(draft.category,this.mutation.current().status))return;
    // A save pressed during a refresh starts after it and uses the newest revision read, never an older one.
    if(reloading(this.activity.current()))await this.activity.whenSettled();
    if(mutationStopped(this.disposed,this.mutation.current().status,this.activity.current()))return;
    const current=newestRevision(this.transactions,transaction);
    await this.mutation.submit(id,()=>this.ports.review.startAnnotate(id,{transactionId:current.id,expectedRevision:current.revision,category:draft.category,note:draft.note.trim()?draft.note.slice(0,1000):null}),key=>this.ports.session.queryOperation(key));
    if(completedMutationStopped(this.disposed,this.mutation.current().status))return;
    await this.reload(false);
  }
  async classify(id:string,stream:Stream,classification:string) {
    if(mutationRevisionConflict(this.mutation.current().status))return;
    if(reloading(this.recurring.current()))await this.recurring.whenSettled();
    if(mutationStopped(this.disposed,this.mutation.current().status,this.recurring.current()))return;
    const current=newestRevision(this.streams,stream);
    await this.mutation.submit(id,()=>this.ports.recurring.startClassify(id,current.id,current.revision,classification),key=>this.ports.session.queryOperation(key));
    if(completedMutationStopped(this.disposed,this.mutation.current().status))return;
    await this.loadRecurring();
  }
  async refreshTransaction(id:string) {
    const cache=this.transactions;
    let cursor:string|null=null;const seen=new Set<string>();
    do {
      const page=await this.ports.ledger.readTransactions({cursor,limit:100,query:id,currency:null,status:null,source:null,category:null});
      if(this.disposed||cache!==this.transactions)return null;
      const match=rememberRows(cache,page.items).find(transaction=>transaction.id===id);
      if(match)return match;
      cursor=page.nextCursor;
      if(cursor&&seen.has(cursor))throw new Error('Transaction search pagination repeated.');
      if(cursor)seen.add(cursor);
    }while(cursor);
    return null;
  }
  private async readActivityPage(query:ActivityQuery,previous:Transactions|null,cache:Map<string,Transaction>):Promise<Transactions>{
    const page=await readOnce(this.transactionReads,JSON.stringify(query),()=>this.ports.ledger.readTransactions(query)),items=rememberRows(cache,page.items);
    const merged=previous?mergeRows(rememberRows(cache,previous.items),items):items;
    // Older services can ignore the account parameter. Keep their cursor for subsequent pages.
    return {...page,items:merged.filter(item=>matchesAccount(item,query.accountId))};
  }
  private async readActivityWindow(query:ActivityQuery,previous:Transactions|null,loadedCount:number):Promise<Transactions>{
    const cache=this.transactions;
    let page=await this.readActivityPage(query,previous,cache);
    const cursors=new Set<string>();
    while(page.nextCursor&&page.items.length<loadedCount){
      if(this.disposed||cache!==this.transactions)break;
      const cursor=page.nextCursor;
      if(cursors.has(cursor))throw new Error('Activity pagination repeated.');
      cursors.add(cursor);
      page=await this.readActivityPage({...query,cursor},page,cache);
    }
    return page;
  }
  private async readRecurringPage(query:ReturnType<typeof recurringQuery>,previous:RecurringData|null):Promise<RecurringData>{
    const cache=this.streams;
    const range=recurringRange(this.now()),summaryPromise=previous?Promise.resolve(previous.summary):this.ports.recurring.readSummary(range.start,range.end);
    const [page,summary]=await Promise.all([this.ports.recurring.readPage(query),summaryPromise]);
    rememberRows(cache,[...page.items,...(summary?.upcoming.map(item=>item.stream)??[]),...(summary?.latestPaymentChanges??[])]);
    const items=rememberRows(cache,page.items),mergedPage:Page={...page,items:previous?mergeRows(rememberRows(cache,previous.page.items),items):items};
    return {page:mergedPage,summary:summary?mergeSummary(summary,cache):null};
  }
  dispose(){this.disposed=true;this.subscriptions.forEach(s=>s.remove());this.snapshot.dispose();this.report.dispose();this.previousReport.dispose();this.activity.dispose();this.recurring.dispose();this.transactions.clear();this.streams.clear();}
}
