import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {deleteTransaction,purgeExpiredTransactionOverrides,restoreTransaction} from '../worker/transaction-overrides';
import {items,payment,receiptLedger,request,type ReceiptLedger} from './helpers/receipt-items';
import {OWNER_LEDGER,SECOND_LEDGER} from './helpers/tenants';

let ledger:ReceiptLedger;
beforeEach(async()=>{ledger=await receiptLedger();});
afterEach(()=>ledger.close());
const withPayment={requestId:request('new-payment'),payment,shop:'North Barn #1204',items};
const onPayment=(name:string,more:object={})=>({requestId:request(name),transactionId:'owner-tx-1',shop:'North Barn',items,...more});

describe('a receipt with a new payment',()=>{
  it('is saved once with the payment, however often the answer is lost',async()=>{
    const before=await ledger.count('transactions');
    const [first,second]=await Promise.all([ledger.post('/receipt-items',withPayment),ledger.post('/receipt-items',withPayment)]);
    const third=await ledger.post('/receipt-items',withPayment);
    expect([first.status,second.status,third.status]).toEqual([201,201,201]);
    expect(third.body.transactionId).toBe(first.body.transactionId);
    expect([await ledger.count('transactions'),await ledger.count('payment_receipts'),await ledger.count('receipt_items')]).toEqual([before!+1,1,2]);
    expect(third.body.receipt).toEqual({id:withPayment.requestId,transactionId:first.body.transactionId,shop:'North Barn',currency:'CAD',toName:1,naming:false,items:[
      {position:1,printed:'KS ORG PNT BTR',name:'KS ORG PNT BTR',kind:'food',foodGroup:null,quantity:null,unit:null,amountMinor:999,currency:'CAD',nameSource:'printed',sure:false},
      {position:2,printed:'BANANAS',name:'BANANAS',kind:'food',foodGroup:'fruit',quantity:0.545,unit:'kg',amountMinor:239,currency:'CAD',nameSource:'printed',sure:true}]});
    expect(ledger.fetcher).not.toHaveBeenCalled();
  });
  it('is not saved in part when the payment is wrong, and never changes its amount',async()=>{
    const before=await ledger.count('transactions');
    await expect(ledger.post('/receipt-items',{...withPayment,payment:{...payment,accountId:'second-account'}})).resolves.toMatchObject({status:400});
    expect([await ledger.count('transactions'),await ledger.count('payment_receipts')]).toEqual([before,0]);
    const {body}=await ledger.post('/receipt-items',withPayment);
    expect(await ledger.db.prepare('SELECT amount_minor FROM transactions WHERE id=?').bind(body.transactionId).first('amount_minor')).toBe(-1588);
  });
  it('refuses other content under the same request',async()=>{
    await ledger.post('/receipt-items',withPayment);
    expect((await ledger.post('/receipt-items',{...withPayment,items:[items[0]]})).status).toBe(409);
    expect((await ledger.post('/receipt-items',{...withPayment,payment:{...payment,amount:'1.00'}})).status).toBe(409);
  });
});

describe('a receipt on a payment that exists',()=>{
  it('is added once, and only replaced or taken away by name',async()=>{
    expect(await ledger.read('owner-tx-1')).toBeNull();
    const {body}=await ledger.post('/receipt-items',onPayment('first'));
    expect((await ledger.post('/receipt-items',onPayment('second'))).status).toBe(409);
    const replaced=await ledger.post('/receipt-items',onPayment('third',{replaces:body.receipt.id,items:[items[1]]}));
    expect(replaced.body.receipt.items).toHaveLength(1);
    expect((await ledger.post('/receipt-items',onPayment('first'))).status).toBe(409);
    const away=()=>ledger.post('/receipt-items',onPayment('fourth',{replaces:request('third'),items:[]}));
    expect([(await away()).body.receipt,(await away()).body.receipt]).toEqual([null,null]);
    expect(await ledger.count('receipt_items')).toBe(0);
  });
  it('replaces once when the same request comes twice at once',async()=>{
    await ledger.post('/receipt-items',onPayment('first'));
    const replace=()=>ledger.post('/receipt-items',onPayment('second',{replaces:request('first'),items:[items[1]]}));
    expect((await Promise.all([replace(),replace()])).map(answer=>[answer.status,answer.body.receipt.items.length])).toEqual([[201,1],[201,1]]);
  });
  it('takes the shop and the currency from the payment, and drops an amount the currency cannot have',async()=>{
    await ledger.db.prepare("INSERT INTO account_currencies(ledger_id,account_id,currency) VALUES('personal','owner-account','JPY')").run();
    await ledger.db.prepare("UPDATE transactions SET currency='JPY' WHERE id='owner-tx-2'").run();
    const {body}=await ledger.post('/receipt-items',{requestId:request('yen'),transactionId:'owner-tx-2',items:[{printed:'お茶',amount:'150'},{printed:'水',amount:'1.50'}]});
    expect(body.receipt).toMatchObject({shop:'owner',currency:'JPY',items:[{amountMinor:150},{amountMinor:null}]});
  });
  it('is shown on the bank row that replaced a payment typed by hand',async()=>{
    await ledger.post('/receipt-items',onPayment('manual'));
    await ledger.db.prepare("UPDATE transactions SET source='plaid' WHERE id='owner-tx-2'").run();
    await ledger.db.prepare("INSERT INTO manual_transaction_matches VALUES('personal','owner-tx-1','owner-tx-2','confirmed',1)").run();
    expect((await ledger.read('owner-tx-2')).transactionId).toBe('owner-tx-1');
  });
  it('reads a receipt saved on a statement row by its alert id',async()=>{
    await ledger.db.prepare("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES('alert','personal','owner-account','2026-11-20','North Barn',-500,'CAD','Food','expense','needs_review','alert','fa')").run();
    await ledger.db.prepare("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES('statement','personal','owner-account','2026-11-21','North Barn',-500,'CAD','Food','expense','confirmed','statement','fs')").run();
    await ledger.post('/receipt-items',{requestId:request('stmt'),transactionId:'statement',shop:'North Barn',items:[{printed:'TEA',amount:'5.00'}]});
    ledger.exec(`PRAGMA foreign_keys=OFF; PRAGMA ignore_check_constraints=ON; DROP TRIGGER transaction_override_confirmed_alert; DROP TRIGGER IF EXISTS alert_event_links_same_scope; DROP TRIGGER IF EXISTS alert_event_links_ledger_scope_insert; DROP TRIGGER IF EXISTS transaction_source_records_ledger_scope_insert; DROP TRIGGER IF EXISTS alert_events_ledger_scope_insert;
      INSERT INTO source_profiles(id,ledger_id,provider,source_kind,display_name,parser_version) VALUES('p','personal','x','bank_alert','x','v');
      INSERT INTO alert_events(id,ledger_id,event_id,observation_id,source_profile_id,parser_version,captured_at,event_time_basis,event_type,direction,amounts_json,completeness_json,payload_digest)
        VALUES('alert','personal','alert','o','p','v','2026-11-20T10:00:00Z','unresolved','purchase_notice','outflow','[]','{}','d');
      INSERT INTO transaction_source_records(id,ledger_id,source_kind,identity_key,transaction_id,account_id,event_id,content_digest) VALUES('s','personal','alert','k','alert','owner-account','alert','d');
      INSERT INTO alert_event_links(id,ledger_id,from_event_id,to_transaction_id,relation,evidence_basis,revision) VALUES('l','personal','alert','statement','confirms','user_review',1); PRAGMA foreign_keys=ON;`);
    expect((await ledger.read('alert'))?.transactionId).toBe('statement');
    const second=await ledger.post('/receipt-items',{requestId:request('alert'),transactionId:'alert',shop:'North Barn',items:[{printed:'COFFEE',amount:'5.00'}]});
    expect(second.status).toBe(409);
    expect(await ledger.count('payment_receipts')).toBe(1);
    expect(await ledger.count('payment_receipts')).toBe(1);
  });
});

describe('a deleted payment',()=>{
  const change=(name:string,revision:number)=>({id:'owner-tx-1',revision,requestId:request(name)});
  it('hides its receipt, takes no new one, and gives it back when it is restored',async()=>{
    await ledger.post('/receipt-items',onPayment('first'));
    await deleteTransaction(ledger.db,OWNER_LEDGER,change('delete',0));
    expect(await ledger.read('owner-tx-1')).toBeNull();
    expect((await ledger.post('/receipt-items',onPayment('late'))).status).toBe(404);
    await restoreTransaction(ledger.db,OWNER_LEDGER,change('restore',1));
    expect((await ledger.read('owner-tx-1')).items).toHaveLength(2);
  });
  it('loses its receipt for good when it is emptied after a year',async()=>{
    await ledger.post('/receipt-items',onPayment('first'));
    await deleteTransaction(ledger.db,OWNER_LEDGER,change('delete',0));
    await purgeExpiredTransactionOverrides(ledger.db,new Date(Date.now()+366*86400000).toISOString());
    expect([await ledger.count('payment_receipts'),await ledger.count('receipt_items')]).toEqual([0,0]);
  });
});

describe('a correction',()=>{
  const correct=(more:object={})=>ledger.post('/receipt-items/name',{transactionId:'owner-tx-1',position:1,name:'Peanut butter',foodGroup:'pantry',...more});
  it('counts for every receipt of the shop, now and later, and stays after a late retry',async()=>{
    await ledger.post('/receipt-items',onPayment('first'));
    await ledger.post('/receipt-items',onPayment('second',{transactionId:'owner-tx-2'}));
    expect((await correct()).body.receipt.items[0]).toMatchObject({name:'Peanut butter',foodGroup:'pantry',nameSource:'person',sure:true});
    expect((await ledger.read('owner-tx-2')).items[0].name).toBe('Peanut butter');
    expect((await ledger.post('/receipt-items',onPayment('first'))).body.receipt.items[0].name).toBe('Peanut butter');
    const later=await ledger.post('/receipt-items',{...withPayment,items:[{printed:'ks org  pnt btr',amount:'9.49'}]});
    expect(later.body.receipt).toMatchObject({toName:0,items:[{name:'Peanut butter',nameSource:'known',sure:true}]});
  });
  it('can be made before the receipt is saved',async()=>{
    await ledger.post('/receipt-items',onPayment('first',{items:[{...items[0],name:'Peanut butter',nameSource:'person'}]}));
    expect((await ledger.post('/receipt-items',onPayment('second',{transactionId:'owner-tx-2'}))).body.receipt.items[0].name).toBe('Peanut butter');
  });
  it('needs a line, a name and a known kind',async()=>{
    await ledger.post('/receipt-items',onPayment('first'));
    expect([(await correct({position:9})).status,(await correct({name:' \u0000 '})).status,(await correct({kind:'toy'})).status]).toEqual([404,400,400]);
  });
});

describe('another ledger',()=>{
  it('never sees, changes or learns anything',async()=>{
    await ledger.post('/receipt-items',onPayment('first'));
    await ledger.post('/receipt-items/name',{transactionId:'owner-tx-1',position:1,name:'Peanut butter'});
    expect(await ledger.read('owner-tx-1',SECOND_LEDGER)).toBeNull();
    const tries=[ledger.post('/receipt-items',onPayment('theirs',{replaces:request('first')}),SECOND_LEDGER),
      ledger.post('/receipt-items/name',{transactionId:'owner-tx-1',position:1,name:'Theirs'},SECOND_LEDGER),
      ledger.post('/receipt-items/names',{transactionId:'owner-tx-1',requestId:request('theirs')},SECOND_LEDGER)];
    expect((await Promise.all(tries)).map(answer=>answer.status)).toEqual([404,404,404]);
    const own=await ledger.post('/receipt-items',onPayment('first',{transactionId:'second-tx-1'}),SECOND_LEDGER);
    expect(own.body.receipt.items[0]).toMatchObject({name:'KS ORG PNT BTR',sure:false});
    expect((await ledger.read('owner-tx-1')).items[0].name).toBe('Peanut butter');
  });
});

describe('wrong input',()=>{
  it.each<[string,object]>([
    ['no payment',{transactionId:undefined}],['two payments',{payment}],['no items',{items:[]}],['too many items',{items:Array(121).fill(items[0])}],
    ['a short request ID',{requestId:'short'}],['an unknown currency',{currency:'XXQ'}],['an amount in words',{items:[{printed:'A',amount:'free'}]}],
    ['a number as amount',{items:[{printed:'A',amount:3.99}]}],['an endless amount',{items:[{printed:'A',amount:'99999999999.00'}]}],
    ['a quantity below zero',{items:[{printed:'A',quantity:-1}]}],['an empty line',{items:[{printed:' \u202e '}]}],['a line that is no object',{items:['A']}],
  ])('refuses %s and saves nothing',async(_,more)=>{
    expect((await ledger.post('/receipt-items',onPayment('wrong',more))).status).toBe(400);
    expect(await ledger.count('payment_receipts')).toBe(0);
  });
  it('cleans text, cuts it, and does not believe a name the app says it knows',async()=>{
    const {body}=await ledger.post('/receipt-items',onPayment('clean',{items:[{printed:'<b>'+'x'.repeat(300),name:'Gold',nameSource:'ai',sure:true,kind:'toy',foodGroup:'fruit'}]}));
    const [item]=body.receipt.items;
    expect(item).toMatchObject({kind:'other',foodGroup:null,nameSource:'printed',sure:false});
    expect(item.printed).toHaveLength(160);
    expect(item.name).toBe(item.printed);
  });
});
