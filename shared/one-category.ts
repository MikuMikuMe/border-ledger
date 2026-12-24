import type {MovedPayment} from './chart-comparison';
import type {HousekeepingProposal,ReviewChoice} from './housekeeping';
import {HousekeepingSession} from './housekeeping-session';

export type CategoryOffer=Extract<HousekeepingProposal,{kind:'category'}>;
type Send=ConstructorParameters<typeof HousekeepingSession>[0];
const finished=new Set<HousekeepingSession['message']>(['saved','undone','refresh']);
type Question={moved:MovedPayment;offers:CategoryOffer[]};

/** Asks for one category when equal payments to one shop sit in two. The answer is saved, and undone, like any review. */
export class OneCategoryPrompt {
  question?:Question;
  saved?:{offer:CategoryOffer;operationId:string};
  /** Why the last answer was not saved. A question that never came stays quiet. */
  failure?:HousekeepingSession['message'];
  private moved:readonly MovedPayment[]=[];
  private answered=new Set<string>();
  private session:HousekeepingSession;

  constructor(send:Send,render:()=>void){
    this.session=new HousekeepingSession((request,signal)=>
      send(request.action==='list'?{...request,moves:true}:request,signal),render);
  }
  get busy(){return this.session.busy;}
  dispose(){this.session.dispose();}

  async find(moved:readonly MovedPayment[]){
    this.moved=moved;
    if(moved.length)await this.session.load('list');
    this.next();
  }
  private next(){
    this.question=this.moved.map(moved=>({moved,offers:this.offersFor(moved)})).find(({offers})=>offers.length);
    this.session.select();
  }
  private offersFor({ids,to}:MovedPayment){
    const fits=(offer:HousekeepingProposal):offer is CategoryOffer=>offer.kind==='category'
      &&!this.answered.has(offer.id)&&offer.rows.some(row=>ids.includes(row.id));
    // The category chosen last is the likelier one.
    return this.session.proposals.filter(fits).sort((a,b)=>Number(b.category===to)-Number(a.category===to));
  }

  private async decide(offer:CategoryOffer,choice:ReviewChoice,refresh:()=>Promise<unknown>){
    this.failure=undefined;
    this.session.select(offer);
    await this.session.inspect(choice);
    const operationId=this.session.preview?.proof.nonce;
    await this.session.apply(refresh);
    const {message}=this.session;
    if(!message||finished.has(message))return operationId;
    this.failure=message;
    this.session.select();
  }
  private answer(){
    this.question!.offers.forEach(({id})=>this.answered.add(id));
    this.next();
  }
  async use(offer:CategoryOffer,refresh:()=>Promise<unknown>){
    const operationId=await this.decide(offer,{decision:'selected',proposalId:offer.id},refresh);
    if(!operationId)return;
    this.saved={offer,operationId};
    this.answer();
  }
  async keepBoth(refresh:()=>Promise<unknown>){
    const offer=this.question!.offers[0];
    if(await this.decide(offer,{decision:'keep_separate',proposalId:offer.id},refresh))this.answer();
  }
  async undo(refresh:()=>Promise<unknown>){
    const {offer,operationId}=this.saved!;
    if(!await this.decide(offer,{decision:'undo',operationId},refresh))return;
    this.saved=undefined;
    this.answered.clear();
    this.next();
  }
}
