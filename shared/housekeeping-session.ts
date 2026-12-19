import type {HousekeepingProposal,HousekeepingRequest,HousekeepingResponse,ReviewChoice,ReviewHistory,ReviewPayment} from './housekeeping';
import {parseProof} from './pulse-operations';
import {getCurrencyMeta} from '../src/domain/currencies';

type Request=HousekeepingRequest & {version:1};
type Reply=HousekeepingResponse & {version:1};
type Preview=Extract<Reply,{action:'preview'}>;
type Page='list'|'history';
type Message='saved'|'unknown'|'conflict'|'failed'|'refresh'|'undone';
const invalid=()=>{throw Error('Invalid review');};
const key=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US');

function requireNames(...values:string[]){
  if(!values.every(value=>typeof value==='string' && value.trim()))invalid();
}

function validatePayment(row:ReviewPayment){
  requireNames(row.id,row.merchant,row.originalMerchant,row.date,row.accountId,row.source);
  if(typeof row.category!=='string')invalid();
  if(!Number.isSafeInteger(row.amountMinor) || !getCurrencyMeta(row.currency))invalid();
}

function validateProposal(proposal:HousekeepingProposal){
  if(!proposal.id || proposal.selected!==false)invalid();
  if(!proposal.rows.length || proposal.rows.length>32)invalid();
  proposal.rows.forEach(validatePayment);
  switch(proposal.kind){
    case 'alias':return requireNames(proposal.alias,proposal.canonical);
    case 'category':return requireNames(proposal.categoryId,proposal.category);
    case 'duplicate':return requireNames(proposal.manualId,proposal.bankId);
    default:invalid();
  }
}

function validateDisclosure({budget,proposal,userId,ledgerId,revision,reportingTimezone}:ReviewHistory['disclosure']){
  requireNames(userId,ledgerId,revision,reportingTimezone);
  validateProposal(proposal);
  const {spendingDeltaMinor:delta}=budget;
  if(delta!==null && !Number.isSafeInteger(delta))invalid();
  if(budget.currencyCovered!==(budget.currency===proposal.rows[0].currency))invalid();
}

function checkedPreview(reply:Reply,choice:ReviewChoice,proposal:HousekeepingProposal):Preview {
  if(reply.action!=='preview')throw Error('preview');
  const {disclosure}=reply;
  validateDisclosure(disclosure);
  if(disclosure.proposal.id!==proposal.id)invalid();
  if(JSON.stringify(disclosure.choice)!==JSON.stringify(choice))invalid();
  return {...reply,proof:parseProof(reply.proof)};
}

function checkedReceipt(reply:Reply,preview:Preview){
  const choice=preview.disclosure.choice;
  const undo=choice.decision==='undo';
  const id=undo?choice.operationId:preview.proof.nonce;
  if(reply.action!=='apply')throw Error('receipt');
  if(reply.operationId!==id || reply.undone!==undo)invalid();
  return undo?'undone':'saved';
}

function failureMessage(error:unknown,action:Request['action']):Message{
  const failure=error as {status?:number;code?:string}|null;
  if(failure?.status===409 || failure?.code==='revision_conflict')return 'conflict';
  return action==='apply'?'unknown':'failed';
}

function validateReply(reply:Reply,input:Request){
  if(reply?.version!==1)invalid();
  if(reply.operation!=='housekeeping' || reply.action!==input.action)invalid();
}

export class HousekeepingSession {
  page?:Page;
  busy=false;
  message?:Message;
  proposals:HousekeepingProposal[]=[];
  history:ReviewHistory[]=[];
  more=false;
  selected?:HousekeepingProposal;
  past?:ReviewHistory;
  preview?:Preview;
  reversed=false;
  excluded=new Set<string>();
  private request?:AbortController;

  constructor(private send:(request:Request,signal:AbortSignal)=>Promise<Reply>,private render:()=>void){}

  dispose(){
    this.request?.abort();
    this.request=undefined;
  }
  close(){
    if(this.busy && this.preview)return;
    this.dispose();
    this.page=undefined;
    this.busy=false;
    this.message=undefined;
    this.select();
  }
  select(proposal?:HousekeepingProposal,past?:ReviewHistory){
    this.preview=undefined;
    this.selected=proposal;
    this.past=past;
    this.reversed=false;
    this.excluded.clear();
    this.render();
  }
  reverse(){
    this.reversed=!this.reversed;
    this.excluded.clear();
    this.render();
  }
  toggle(id:string){
    if(this.excluded.has(id))this.excluded.delete(id);
    else this.excluded.add(id);
    this.render();
  }
  get editable(){
    const group=this.selected;
    if(group?.kind!=='alias' || this.past)return [];
    const name=key(this.reversed?group.canonical:group.alias);
    return group.rows.filter(row=>key(row.merchant)===name).map(row=>row.id);
  }
  get choice():ReviewChoice|undefined{
    const proposal=this.selected;
    if(!proposal)return;
    if(this.past)return {decision:'undo',operationId:this.past.operationId};
    const proposalId=proposal.id;
    if(proposal.kind==='duplicate')return {decision:'link',proposalId};
    if(proposal.kind==='category')return {decision:'selected',proposalId};
    const rowIds=this.editable.filter(id=>!this.excluded.has(id));
    if(rowIds.length)return {decision:'selected',proposalId,rowIds,...(this.reversed?{reverse:true as const}:{})};
  }

  private async run(input:Request,receive:(reply:Reply)=>void){
    if(this.busy)return;
    const token=this.request=new AbortController();
    this.message=undefined;
    this.busy=true;
    this.render();
    const deadline=setTimeout(()=>token.abort(),30_000);
    const stopped=new Promise<never>((_,reject)=>token.signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
    try{
      const reply=await Promise.race([this.send(input,token.signal),stopped]);
      if(this.request!==token)return;
      validateReply(reply,input);
      receive(reply);
    }catch(error){
      if(this.request!==token)return;
      this.message=failureMessage(error,input.action);
      this.preview=undefined;
    }finally{
      clearTimeout(deadline);
      if(this.request===token){
        this.busy=false;
        this.render();
      }
    }
  }
  load(page:Page,append=false){
    if(this.busy)return;
    this.page=page;
    this.proposals=[];
    if(!append)this.history=[];
    this.select();
    const common={version:1,operation:'housekeeping'} as const;
    const input:Request=page==='list'?{...common,action:'list'}:{...common,action:'history',offset:this.history.length};
    return this.run(input,reply=>{
      if(reply.action==='list'){
        reply.proposals.forEach(validateProposal);
        this.proposals=reply.proposals;
      }else if(reply.action==='history'){
        reply.history.forEach(row=>validateDisclosure(row.disclosure));
        this.history=this.history.concat(reply.history);
        this.more=reply.history.length===100;
      }
    });
  }
  inspect(choice=this.choice){
    const proposal=this.selected;
    if(!choice || !proposal)return;
    return this.run({version:1,operation:'housekeeping',action:'preview',choice},reply=>{
      this.preview=checkedPreview(reply,choice,proposal);
    });
  }
  apply(refresh:()=>Promise<unknown>){
    const preview=this.preview;
    if(!preview || this.busy)return;
    const {proof,disclosure:{choice}}=preview;
    return this.run({version:1,operation:'housekeeping',action:'apply',choice,consent:true,proof},reply=>{
      this.message=checkedReceipt(reply,preview);
      this.page=undefined;
      this.select();
      const token=this.request;
      void refresh().catch(()=>{
        if(this.request===token){this.message='refresh';this.render();}
      });
    });
  }
}
