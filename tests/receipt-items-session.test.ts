import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {handleAiApi} from '../worker/ai-http';
import type {FinancialContext} from '../worker/financial-authority';
import {ManualTransactionConflict} from '../worker/manual-transactions';
import type {ReadItem,ReceiptReading,SavedItem} from '../shared/receipt-items';
import {ReceiptItemsSession,type ReceiptItemsState,type ReceiptPayment,type ReceiptSend} from '../shared/receipt-items-session';
import {chat,origin,receiptLedger,secret,type ReceiptLedger} from './helpers/receipt-items';
import {OWNER_LEDGER} from './helpers/tenants';

let ledger:ReceiptLedger;
beforeEach(async()=>{ledger=await receiptLedger();vi.spyOn(console,'error').mockImplementation(()=>{});});
afterEach(()=>{vi.restoreAllMocks();ledger.close();});

const payment:ReceiptPayment={accountId:'owner-account',date:'2026-11-20',merchant:'North Barn #1204',category:'Food',currency:'CAD',kind:'expense',amount:'15.88'};
const unsureItem:ReadItem={printed:'KS ORG PNT BTR',name:'KS ORG PNT BTR',kind:'food',foodGroup:null,quantity:null,unit:null,amount:'9.99',nameSource:'printed',sure:false};
const bananas:ReadItem={printed:'BANANAS',name:'BANANAS',kind:'food',foodGroup:'fruit',quantity:0.545,unit:'kg',amount:'2.39',nameSource:'printed',sure:true};
const reading:ReceiptReading={shop:'North Barn #1204',currency:'CAD',total:null,incomplete:false,items:[unsureItem,bananas]};
const clearReading:ReceiptReading={...reading,items:[{...unsureItem,sure:true},bananas]};
const another:ReceiptReading={...reading,items:[bananas]};
const peanut={line:1,name:'Kirkland Signature organic peanut butter',kind:'food',group:'pantry',sure:true};

type Call={method:string;path:string;body:string|undefined};
type Sent=Omit<Call,'body'>&{body:Record<string,unknown>};
type ErrorBody={error?:string;message?:string;code?:string}|null;
// A conflict of the manual ledger is answered with 409, as the worker's own error mapping does in worker/index.ts.
async function dispatch(context:FinancialContext,call:Call){
  const init:RequestInit={method:call.method,...call.body===undefined?{}:{body:call.body}};
  const request=new Request(origin+'/api/analysis'+call.path,init);
  try{
    return await handleAiApi(request,{db:ledger.db,context,root:'/api/analysis',env:{secret,origin,fetcher:ledger.fetcher}});
  }catch(error){
    if(error instanceof ManualTransactionConflict)throw Object.assign(new Error(error.message),{status:error.status,code:error.code});
    throw error;
  }
}
function refusal(response:Response,data:ErrorBody){
  return Object.assign(new Error(data?.error??data?.message??'Request failed'),{status:response.status,code:data?.code});
}
// Runs one call of the session against the real analysis route with the local SQLite database.
async function fromWorker(context:FinancialContext,call:Call){
  const response=await dispatch(context,call);
  const text=await response!.text(),data=(text?JSON.parse(text):null) as ErrorBody;
  if(response!.ok)return data as unknown;
  throw refusal(response!,data);
}
type RawCall={method:string;path:string;body:string|undefined};
type Harness={session:ReceiptItemsSession;calls:Sent[];states:ReceiptItemsState[]};
function harness(options:{context?:FinancialContext;onCall?:(call:RawCall,pass:()=>Promise<unknown>)=>Promise<unknown>}={}):Harness{
  const calls:Sent[]=[],states:ReceiptItemsState[]=[];
  const send:ReceiptSend=async(path,init)=>{
    const call:RawCall={method:init.method,path,body:init.body};
    calls.push({method:call.method,path:call.path,body:call.body===undefined?{}:JSON.parse(call.body) as Record<string,unknown>});
    const pass=()=>fromWorker(options.context??OWNER_LEDGER,call);
    return options.onCall?options.onCall(call,pass):pass();
  };
  const session=new ReceiptItemsSession(send);
  session.subscribe(()=>states.push(session.state));
  return {session,calls,states};
}
const count=(table:string)=>ledger.db.prepare('SELECT count(*) AS n FROM '+table).first<number>('n');
// What the database holds for one payment, read with SQL and not through the session.
type ItemRow=Omit<SavedItem,'sure'>&{sure:number};
const savedItems=(id:string)=>ledger.db.prepare(`SELECT position,printed,name,kind,food_group AS foodGroup,quantity,unit,amount_minor AS amountMinor,currency,name_source AS nameSource,sure
  FROM receipt_items WHERE transaction_id=? ORDER BY position`).bind(id).all<ItemRow>();
const namesCalls=(calls:Sent[])=>calls.filter(call=>call.path==='/receipt-items/names');
const follow=(session:ReceiptItemsSession)=>session.whenNamed();
const isSaveCall=(call:RawCall)=>call.method==='POST'&&call.path==='/receipt-items';

describe('saving a payment with the lines of its receipt',()=>{
  it('a. saves the payment and its items together, in one state the screens can show',async()=>{
    const {session,calls,states}=harness();
    expect(session.state).toEqual({status:'idle',reason:null,transactionId:null,receipt:null,items:[],naming:'idle',canRetry:false});
    await session.save(payment,reading);
    expect([states[0].status,states[1].status]).toEqual(['saving','saved']);
    await follow(session);
    expect(states.some(state=>state.status==='failed')).toBe(false);
    expect(states.at(-1)?.status).toBe('saved');
    expect(calls.map(call=>call.method+' '+call.path)).toEqual(['POST /receipt-items','POST /receipt-items/names']);
    const id=session.state.transactionId!;
    expect(session.state).toMatchObject({status:'saved',reason:null,canRetry:false,naming:'not_allowed',transactionId:id});
    expect(session.state.items).toMatchObject([
      {position:1,printed:'KS ORG PNT BTR',name:'KS ORG PNT BTR',kind:'food',foodGroup:null,quantity:null,unit:null,amountMinor:999,currency:'CAD',nameSource:'printed',sure:false},
      {position:2,printed:'BANANAS',name:'BANANAS',kind:'food',foodGroup:'fruit',quantity:0.545,unit:'kg',amountMinor:239,currency:'CAD',nameSource:'printed',sure:true},
    ]);
    // The rows are in the database: one payment with its two lines, and nothing else changed.
    expect(await ledger.db.prepare('SELECT merchant,amount_minor AS minor,currency FROM transactions WHERE id=?').bind(id).first()).toEqual({merchant:'North Barn #1204',minor:-1588,currency:'CAD'});
    expect((await savedItems(id)).results.map(row=>({position:row.position,printed:row.printed,amountMinor:row.amountMinor}))).toEqual([
      {position:1,printed:'KS ORG PNT BTR',amountMinor:999},{position:2,printed:'BANANAS',amountMinor:239}]);
    expect(await count('payment_receipts')).toBe(1);
    expect(await count('transactions')).toBe(5);
  });

  it('a. saves a receipt with no unclear line and asks for no names',async()=>{
    const {session,calls}=harness();
    await session.save(payment,clearReading);
    expect(session.state).toMatchObject({status:'saved',reason:null,naming:'idle',canRetry:false});
    expect(session.state.items).toHaveLength(2);
    expect(namesCalls(calls)).toEqual([]);
    expect(session.state.receipt).toMatchObject({toName:0,naming:false});
    expect(await count('payment_receipts')).toBe(1);
  });

  it('a. saves a payment without lines as saved without items, and sends nothing',async()=>{
    const {session,calls}=harness();
    await session.save(payment,{...reading,items:[]});
    expect(session.state).toEqual({status:'saved_without_items',reason:null,transactionId:null,receipt:null,items:[],naming:'idle',canRetry:false});
    expect(calls).toEqual([]);
    expect(await count('payment_receipts')).toBe(0);
  });

  it('b. after the answer is lost, retry sends the same requestId and there is exactly one payment',async()=>{
    let lose=true;
    const loseFirstAnswer=async(call:RawCall,pass:()=>Promise<unknown>)=>{
      const answer=await pass();
      if(lose&&isSaveCall(call)){lose=false;throw new Error('The ledger could not be reached.');}
      return answer;
    };
    const {session,calls,states}=harness({onCall:loseFirstAnswer});
    await session.save(payment,reading);
    expect(session.state).toMatchObject({status:'failed',reason:'unavailable',canRetry:true,transactionId:null,receipt:null,items:[],naming:'idle'});
    // The first answer was lost, but the worker had saved both rows.
    expect(await count('transactions')).toBe(5);
    expect(await count('payment_receipts')).toBe(1);
    await session.retry();
    expect([...new Set(states.map(state=>state.status))]).toEqual(['saving','failed','saved']);
    await follow(session);
    expect(calls[0].body.requestId).toBe(calls[1].body.requestId);
    expect(String(calls[0].body.requestId)).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    // SQL, not the session: one payment, one receipt, two lines.
    expect(await ledger.db.prepare("SELECT count(*) AS n FROM transactions WHERE ledger_id='personal' AND merchant='North Barn #1204' AND amount_minor=-1588 AND date='2026-11-20'").first<number>('n')).toBe(1);
    expect(await ledger.db.prepare("SELECT count(*) AS n FROM transactions WHERE ledger_id='personal'").first<number>('n')).toBe(3);
    expect(await count('transactions')).toBe(5);
    expect(await count('payment_receipts')).toBe(1);
    expect(await count('receipt_items')).toBe(2);
    const id=session.state.transactionId!;
    expect((await savedItems(id)).results).toHaveLength(2);
    expect(session.state).toMatchObject({status:'saved',reason:null,canRetry:false,naming:'not_allowed',items:[{printed:'KS ORG PNT BTR'},{printed:'BANANAS'}]});
  });

  it('b. a refusal the server makes is shown with its reason and is not offered for retry',async()=>{
    const {session}=harness();
    await session.save(payment,{...reading,items:[{...bananas,amount:'free'}]});
    expect(session.state).toMatchObject({status:'failed',reason:'invalid',canRetry:false,transactionId:null});
    expect(await count('transactions')).toBe(4);
    expect(await count('payment_receipts')).toBe(0);
    await session.retry();
    expect(session.state.status).toBe('failed');
  });
});

describe('names of an unclear line',()=>{
  it('c. asks for names exactly once after saving, and shows them when they arrive',async()=>{
    await ledger.allowAi();
    ledger.fetcher.mockResolvedValue(chat({items:[peanut]}));
    const {session,calls}=harness();
    await session.save(payment,reading);
    expect(session.state).toMatchObject({status:'saved',naming:'asking',reason:null});
    expect(namesCalls(calls)).toHaveLength(1);
    await follow(session);
    expect(session.state).toMatchObject({status:'saved',reason:null,naming:'named',items:[
      {position:1,printed:'KS ORG PNT BTR',name:peanut.name,kind:'food',foodGroup:'pantry',nameSource:'ai',sure:true},
      {position:2,name:'BANANAS',nameSource:'printed',sure:true}]});
    expect(ledger.fetcher).toHaveBeenCalledOnce();
    expect(namesCalls(calls)).toHaveLength(1);
    // Saving the same reading again and opening the receipt later ask nobody again.
    await session.save(payment,reading);
    await follow(session);
    expect(namesCalls(calls)).toHaveLength(1);
    expect(ledger.fetcher).toHaveBeenCalledOnce();
    const second=harness();
    await second.session.load(session.state.transactionId!);
    expect(second.session.state).toMatchObject({status:'saved',naming:'idle',items:[{name:peanut.name,sure:true},{name:'BANANAS'}]});
    expect(namesCalls(second.calls)).toEqual([]);
    expect(ledger.fetcher).toHaveBeenCalledOnce();
    expect(await count('receipt_names')).toBe(1);
  });

  it('f. not_allowed for the names is no error: the items stay with their printed words',async()=>{
    const {session,calls,states}=harness();
    await session.save(payment,reading);
    await follow(session);
    expect(ledger.fetcher).not.toHaveBeenCalled();
    expect(namesCalls(calls)).toHaveLength(1);
    expect([states[0].status,states[1].status]).toEqual(['saving','saved']);
    expect(states.some(state=>state.status==='failed')).toBe(false);
    expect(session.state).toMatchObject({status:'saved',reason:null,canRetry:false,naming:'not_allowed',items:[
      {position:1,printed:'KS ORG PNT BTR',name:'KS ORG PNT BTR',nameSource:'printed',sure:false},
      {position:2,printed:'BANANAS',name:'BANANAS',nameSource:'printed',sure:true}]});
    expect(session.state.items).toHaveLength(2);
    expect(console.error).not.toHaveBeenCalled();
    expect((await savedItems(session.state.transactionId!)).results.map(row=>row.printed)).toEqual(['KS ORG PNT BTR','BANANAS']);
  });
});

describe('opening, correcting and removing a receipt',()=>{
  it('d. a corrected name is there after load, and on a second receipt of the same shop',async()=>{
    const {session,calls}=harness();
    await session.save(payment,reading);
    await follow(session);
    const first=session.state.transactionId!;
    await session.rename(1,'Peanut butter');
    expect(session.state).toMatchObject({status:'saved',reason:null,items:[
      {position:1,name:'Peanut butter',nameSource:'person',sure:true},
      {position:2,name:'BANANAS'}]});
    const reopened=harness();
    await reopened.session.load(first);
    expect(reopened.session.state).toMatchObject({status:'saved',reason:null,transactionId:first,items:[{name:'Peanut butter',nameSource:'person',sure:true},{name:'BANANAS'}]});
    // A second receipt of the same shop, on another payment, knows the corrected name before asking anyone.
    const sameShop:ReceiptReading={...reading,shop:'North Barn',items:[{...unsureItem,printed:'KS ORG  PNT BTR',name:'KS ORG  PNT BTR',sure:false},bananas]};
    const second=harness();
    await second.session.save('owner-tx-2',sameShop);
    expect(second.session.state).toMatchObject({status:'saved',reason:null,naming:'idle',transactionId:'owner-tx-2',receipt:{toName:0,shop:'North Barn'},items:[
      {position:1,name:'Peanut butter',nameSource:'known',sure:true},
      {position:2,name:'BANANAS',nameSource:'printed',sure:true}]});
    expect(namesCalls(second.calls)).toEqual([]);
    expect(namesCalls(calls)).toHaveLength(1);
    expect(ledger.fetcher).not.toHaveBeenCalled();
    expect(await ledger.db.prepare("SELECT name,source FROM receipt_names WHERE ledger_id='personal' AND shop_key='north barn' AND printed_key='ks org pnt btr'").first()).toEqual({name:'Peanut butter',source:'person'});
    expect((await savedItems('owner-tx-2')).results.map(row=>row.name)).toEqual(['Peanut butter','BANANAS']);
  });

  it('e. a second receipt for one payment gives a clear reason and keeps the first',async()=>{
    const {session,calls}=harness();
    await session.save('owner-tx-1',reading);
    await follow(session);
    const saved=calls[0].body.requestId;
    expect(session.state.items).toHaveLength(2);
    await session.save('owner-tx-1',another);
    expect(session.state).toMatchObject({status:'failed',reason:'already_has_receipt',canRetry:false,transactionId:'owner-tx-1'});
    expect(session.state.receipt?.id).toBe(saved);
    expect(session.state.items.map(item=>item.printed)).toEqual(['KS ORG PNT BTR','BANANAS']);
    await session.retry();
    expect(session.state.status).toBe('failed');
    expect(await count('payment_receipts')).toBe(1);
    expect(await count('receipt_items')).toBe(2);
    expect((await savedItems('owner-tx-1')).results.map(row=>[row.printed,row.name])).toEqual([['KS ORG PNT BTR','KS ORG PNT BTR'],['BANANAS','BANANAS']]);
    expect(await ledger.db.prepare("SELECT count(*) AS n FROM transactions WHERE ledger_id='personal'").first<number>('n')).toBe(2);
    const opened=harness();
    await opened.session.load('owner-tx-1');
    expect(opened.session.state).toMatchObject({status:'saved',items:[{printed:'KS ORG PNT BTR'},{printed:'BANANAS'}]});
  });

  it('g. remove takes the receipt away and leaves the payment as it was',async()=>{
    const {session,calls}=harness();
    await session.save('owner-tx-1',reading);
    await follow(session);
    expect(session.state.status).toBe('saved');
    await session.remove();
    expect(session.state).toEqual({status:'saved_without_items',reason:null,transactionId:'owner-tx-1',receipt:null,items:[],naming:'idle',canRetry:false});
    expect(calls.at(-1)?.path).toBe('/receipt-items');
    expect(calls.at(-1)?.body).toMatchObject({transactionId:'owner-tx-1',replaces:calls[0].body.requestId,items:[]});
    expect(await count('payment_receipts')).toBe(0);
    expect(await count('receipt_items')).toBe(0);
    expect(await ledger.db.prepare("SELECT amount_minor AS minor,merchant FROM transactions WHERE id='owner-tx-1'").first()).toEqual({minor:-100,merchant:'owner'});
    const reopened=harness();
    await reopened.session.load('owner-tx-1');
    expect(reopened.session.state).toMatchObject({status:'saved_without_items',receipt:null,items:[],reason:null});
  });

  it('remove works on a payment without a receipt and on a newly saved payment',async()=>{
    const {session}=harness();
    await session.load('owner-tx-1');
    expect(session.state).toMatchObject({status:'saved_without_items',receipt:null,items:[]});
    await session.save(payment,reading);
    await follow(session);
    const id=session.state.transactionId!;
    await session.remove();
    expect(session.state).toMatchObject({status:'saved_without_items',transactionId:id,receipt:null,items:[]});
    expect(await count('payment_receipts')).toBe(0);
    expect(await ledger.db.prepare('SELECT amount_minor AS minor FROM transactions WHERE id=?').bind(id).first('minor')).toBe(-1588);
  });
});
