import type {HousekeepingProposal,HousekeepingRequest,HousekeepingResponse,ReviewChoice,ReviewHistory,ReviewPayment,ReviewSelection} from './housekeeping';
import {parseProof} from './pulse-operations';
import {getCurrencyMeta} from '../src/domain/currencies';

type Request=HousekeepingRequest & {version:1};
type Reply=HousekeepingResponse & {version:1};
type Preview=Extract<Reply,{action:'preview'}>;
type Page='list'|'history';
export type Message='saved'|'unknown'|'conflict'|'failed'|'refresh'|'undone'|'savedMany'|'undoneMany';
export const MANY_LIMIT=20;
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

function checkDisclosures(items:ReviewHistory['disclosure'][],expected:number){
  if(items.length!==expected)invalid();
  items.forEach(item=>{
    requireNames(item.userId,item.ledgerId,item.revision,item.reportingTimezone);
    validateProposal(item.proposal);
  });
}

function checkManyPreview(reply:Preview,choice:Extract<ReviewSelection,{decision:'selected_many'}>){
  const disclosures=reply.disclosures??[];
  checkDisclosures(disclosures,choice.proposalIds.length);
  if(disclosures.some((item,index)=>item.proposal.id!==choice.proposalIds[index]))invalid();
  if(disclosures.some(item=>item.choice.decision!==(item.proposal.kind==='duplicate'?'link':'selected')))invalid();
}

function checkUndoManyPreview(reply:Preview,choice:Extract<ReviewSelection,{decision:'undo_many'}>){
  checkDisclosures(reply.disclosures??[],choice.operationIds.length);
}

function checkSinglePreview(choice:ReviewChoice,proposal:HousekeepingProposal|undefined,disclosure:ReviewHistory['disclosure']){
  if(proposal && disclosure.proposal.id!==proposal.id)invalid();
  if(JSON.stringify(disclosure.choice)!==JSON.stringify(choice))invalid();
}

function checkedPreview(reply:Reply,choice:ReviewSelection,proposal?:HousekeepingProposal):Preview {
  if(reply.action!=='preview')throw Error('preview');
  const {disclosure}=reply;
  validateDisclosure(disclosure);
  if(choice.decision==='selected_many')checkManyPreview(reply,choice);
  else if(choice.decision==='undo_many')checkUndoManyPreview(reply,choice);
  else checkSinglePreview(choice,proposal,disclosure);
  return {...reply,proof:parseProof(reply.proof)};
}

function checkedReceipt(reply:Reply,preview:Preview):Message{
  const choice=preview.disclosure.choice;
  const undo=choice.decision==='undo';
  const id=undo?choice.operationId:preview.proof.nonce;
  if(reply.action!=='apply')throw Error('receipt');
  if(reply.operationId!==id || reply.undone!==undo)invalid();
  return undo?'undone':'saved';
}

function validOperationIds(ids:string[]){
  if(!ids.length)return false;
  if(new Set(ids).size!==ids.length)return false;
  return ids.every(id=>typeof id==='string' && id.length===36);
}

function checkedManyReceipt(reply:Reply,preview:Preview):Message{
  const manyChoice=(preview as Preview & {choice?:ReviewSelection}).choice;
  const undoMany=manyChoice?.decision==='undo_many';
  if(reply.action!=='apply')throw Error('receipt');
  if(!validOperationIds(reply.operationIds??[]))invalid();
  if(reply.undone!==undoMany)invalid();
  // operationIds are the journal ids; operationId echoes the proof nonce for many.
  return undoMany?'undoneMany':'savedMany';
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

function rowIdsOf(proposal:HousekeepingProposal){return proposal.rows.map(row=>row.id);}
function overlaps(a:HousekeepingProposal,b:HousekeepingProposal){
  const mine=new Set(rowIdsOf(a));
  return rowIdsOf(b).some(id=>mine.has(id));
}
function overlapsHistory(a:ReviewHistory,b:ReviewHistory){return overlaps(a.disclosure.proposal,b.disclosure.proposal);}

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
  // Selection mode: chosen proposal ids on the list page, chosen history operations on the history page.
  selecting=false;
  chosen=new Set<string>();
  undoChosen=new Set<string>();
  reviewing=false;
  savedManyIds:string[]=[];
  previewChoice?:ReviewSelection;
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
    this.clearSelection();
    this.select();
  }
  clearSelection(){
    this.selecting=false;
    this.chosen.clear();
    this.undoChosen.clear();
    this.reviewing=false;
    this.savedManyIds=[];
    this.previewChoice=undefined;
  }
  select(proposal?:HousekeepingProposal,past?:ReviewHistory){
    this.preview=undefined;
    this.previewChoice=undefined;
    this.selected=proposal;
    this.past=past;
    this.reversed=false;
    this.excluded.clear();
    if(proposal)this.reviewing=false;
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

  // --- Selection mode ---
  startSelecting(proposal?:HousekeepingProposal){
    this.selecting=true;
    this.chosen.clear();
    this.undoChosen.clear();
    if(proposal && this.chosenProposalIds(proposal).length===1)this.chosen.add(proposal.id);
    this.render();
  }
  startUndoSelecting(entry?:ReviewHistory){
    this.selecting=true;
    this.chosen.clear();
    this.undoChosen.clear();
    if(entry&&entry.undoneAt===null)this.undoChosen.add(entry.operationId);
    this.render();
  }
  cancelSelecting(){
    this.selecting=false;
    this.reviewing=false;
    this.chosen.clear();
    this.undoChosen.clear();
    this.preview=undefined;
    this.previewChoice=undefined;
    this.render();
  }
  chosenProposalIds(proposal:HousekeepingProposal){return [proposal.id];}
  get chosenProposals(){
    return this.proposals.filter(item=>this.chosen.has(item.id));
  }
  blockedBy(proposal:HousekeepingProposal):HousekeepingProposal|undefined{
    return this.chosenProposals.find(item=>item.id!==proposal.id && overlaps(item,proposal));
  }
  isBlocked(proposal:HousekeepingProposal){return !!this.blockedBy(proposal);}
  toggleProposal(proposal:HousekeepingProposal):boolean{
    if(this.chosen.has(proposal.id)){
      this.chosen.delete(proposal.id);
      this.preview=undefined;
      this.previewChoice=undefined;
      this.render();
      return true;
    }
    if(this.isBlocked(proposal))return false;
    if(this.chosen.size>=MANY_LIMIT)return false;
    this.chosen.add(proposal.id);
    this.render();
    return true;
  }
  selectAll(){
    this.chosen.clear();
    for(const proposal of this.proposals){
      if(this.chosen.size>=MANY_LIMIT)break;
      if(this.isBlocked(proposal))continue;
      // blockedBy reads chosen, so re-check against live set each iteration.
      const clash=[...this.chosen].some(id=>{
        const other=this.proposals.find(item=>item.id===id);
        return other && overlaps(other,proposal);
      });
      if(clash)continue;
      this.chosen.add(proposal.id);
    }
    this.render();
  }
  toggleHistory(entry:ReviewHistory):boolean{
    if(entry.undoneAt!==null)return false;
    if(this.undoChosen.has(entry.operationId)){
      this.undoChosen.delete(entry.operationId);
      this.preview=undefined;
      this.previewChoice=undefined;
      this.render();
      return true;
    }
    if(this.isHistoryBlocked(entry))return false;
    if(this.undoChosen.size>=MANY_LIMIT)return false;
    this.undoChosen.add(entry.operationId);
    this.render();
    return true;
  }
  get undoableHistory(){
    return this.history.filter(item=>item.undoneAt===null);
  }
  get undoableChosen(){
    return this.undoableHistory.filter(item=>this.undoChosen.has(item.operationId));
  }
  historyBlockedBy(entry:ReviewHistory):ReviewHistory|undefined{
    return this.undoableChosen.find(item=>item.operationId!==entry.operationId&&overlapsHistory(item,entry));
  }
  isHistoryBlocked(entry:ReviewHistory){return !!this.historyBlockedBy(entry);}
  selectAllHistory(){
    this.undoChosen.clear();
    for(const entry of this.undoableHistory){
      if(this.undoChosen.size>=MANY_LIMIT)break;
      const clash=[...this.undoChosen].some(id=>{
        const other=this.history.find(item=>item.operationId===id);
        return other&&overlapsHistory(other,entry);
      });
      if(clash)continue;
      this.undoChosen.add(entry.operationId);
    }
    this.render();
  }
  get canReviewUndo(){return this.undoChosen.size>=2;}
  openUndoReview(){
    if(!this.canReviewUndo)return;
    this.reviewing=true;
    this.preview=undefined;
    this.previewChoice=undefined;
    this.render();
  }
  removeUndoChosen(operationId:string){
    if(!this.undoChosen.delete(operationId))return;
    this.preview=undefined;
    this.previewChoice=undefined;
    this.render();
  }
  get historyUndoChoice():ReviewSelection|undefined{
    if(this.undoChosen.size<2)return undefined;
    return {decision:'undo_many',operationIds:this.undoableChosen.map(item=>item.operationId)};
  }
  inspectUndoHistory(){
    const choice=this.historyUndoChoice;
    if(!choice||this.busy)return;
    this.previewChoice=choice;
    return this.run({version:1,operation:'housekeeping',action:'preview',choice},reply=>{
      this.preview=checkedPreview(reply,choice);
      (this.preview as Preview & {choice?:ReviewSelection}).choice=choice;
    });
  }
  get canReview(){return this.chosen.size>=2;}
  openReview(){
    if(!this.canReview)return;
    this.reviewing=true;
    this.preview=undefined;
    this.previewChoice=undefined;
    this.render();
  }
  backFromReview(){
    this.reviewing=false;
    this.preview=undefined;
    this.previewChoice=undefined;
    this.render();
  }
  removeChosen(proposalId:string){
    if(!this.chosen.delete(proposalId))return;
    this.preview=undefined;
    this.previewChoice=undefined;
    this.render();
  }
  get manyChoice():ReviewSelection|undefined{
    if(this.chosen.size<2)return undefined;
    return {decision:'selected_many',proposalIds:this.chosenProposals.map(item=>item.id)};
  }
  get undoManyChoice():ReviewSelection|undefined{
    if(this.page==='history')return this.historyUndoChoice;
    if(this.savedManyIds.length<2)return undefined;
    return {decision:'undo_many',operationIds:[...this.savedManyIds]};
  }
  inspectMany(){
    const choice=this.manyChoice;
    if(!choice || this.busy)return;
    this.previewChoice=choice;
    return this.run({version:1,operation:'housekeeping',action:'preview',choice},reply=>{
      this.preview=checkedPreview(reply,choice);
      (this.preview as Preview & {choice?:ReviewSelection}).choice=choice;
    });
  }
  inspectUndoMany(){
    const choice=this.undoManyChoice;
    if(!choice || this.busy)return;
    this.previewChoice=choice;
    // Keep the notice visible while the undo preview loads.
    this.message='savedMany';
    return this.run({version:1,operation:'housekeeping',action:'preview',choice},reply=>{
      this.preview=checkedPreview(reply,choice);
      (this.preview as Preview & {choice?:ReviewSelection}).choice=choice;
    });
  }
  back(){
    if(this.reviewing){this.backFromReview();return true;}
    if(this.selecting){this.cancelSelecting();return true;}
    return false;
  }

  private failRun(error:unknown,action:Request['action'],token:AbortController){
    if(this.request!==token)return;
    this.message=failureMessage(error,action);
    this.preview=undefined;
  }
  private finishRun(token:AbortController){
    if(this.request!==token)return;
    this.busy=false;
    this.render();
  }
  private startMessage(input:Request){
    const keep=input.action==='preview'&&this.previewChoice?.decision==='undo_many'&&this.page!=='history';
    this.message=keep?'savedMany':undefined;
  }
  private async run(input:Request,receive:(reply:Reply)=>void){
    if(this.busy)return;
    const token=this.request=new AbortController();
    this.startMessage(input);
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
      this.failRun(error,input.action,token);
    }finally{
      clearTimeout(deadline);
      this.finishRun(token);
    }
  }
  load(page:Page,append=false){
    if(this.busy)return;
    this.page=page;
    this.proposals=[];
    if(!append)this.history=[];
    this.clearSelection();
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
  private manyChoiceStale(choice:ReviewSelection){
    if(choice.decision==='selected_many')return choice.proposalIds.some(id=>!this.chosen.has(id));
    if(choice.decision==='undo_many')return choice.operationIds.some(id=>!this.savedManyIds.includes(id)&&!this.undoChosen.has(id));
    return false;
  }
  private applyMany(reply:Reply,preview:Preview,tokenChoice:ReviewSelection,refresh:()=>Promise<unknown>){
    this.message=checkedManyReceipt(reply,preview);
    this.savedManyIds=tokenChoice.decision==='selected_many'?[...((reply as Extract<Reply,{action:'apply'}>).operationIds??[])]:[];
    this.preview=undefined;
    this.previewChoice=undefined;
    this.reviewing=false;
    this.selecting=false;
    this.chosen.clear();
    this.undoChosen.clear();
    const token=this.request;
    void refresh().catch(()=>{
      if(this.request===token){this.message='refresh';this.render();}
    });
  }
  private applySingle(reply:Reply,preview:Preview,refresh:()=>Promise<unknown>){
    this.message=checkedReceipt(reply,preview);
    this.page=undefined;
    this.select();
    const token=this.request;
    void refresh().catch(()=>{
      if(this.request===token){this.message='refresh';this.render();}
    });
  }
  private clearPreview(){ this.preview=undefined; this.previewChoice=undefined; }
  private freshPreview(){
    const many=this.previewChoice;
    if(!many||!this.manyChoiceStale(many))return true;
    this.clearPreview();
    this.render();
    return false;
  }
  private canApply(){ return !!this.preview&&!this.busy&&this.freshPreview(); }
  apply(refresh:()=>Promise<unknown>){
    if(!this.canApply())return;
    const preview=this.preview!;
    const many=this.previewChoice;
    const choice:ReviewSelection=many??preview.disclosure.choice;
    return this.run({version:1,operation:'housekeeping',action:'apply',choice,consent:true,proof:preview.proof},reply=>{
      if(many?.decision==='selected_many'||many?.decision==='undo_many') this.applyMany(reply,preview,many,refresh);
      else this.applySingle(reply,preview,refresh);
    });
  }
  undoManyRequest(){
    return this.undoManyChoice;
  }
}
