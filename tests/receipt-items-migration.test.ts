import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {applyMigrations,createD1Fixture,currentMigrationNames} from './helpers/d1';
import {provisionWebOwner,VERIFIED_WEB_ENV} from './helpers/web-identity';
import {callRoute,routeRequest,seedRouteTenants} from './helpers/tenant-routes';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {seedTenants} from './helpers/tenants';
import type {D1Database} from '../worker/db-types';

const digest="'"+'a'.repeat(64)+"'";
const receipt=(ledger:string,payment:string,request='request-0000000001')=>`INSERT INTO payment_receipts(ledger_id,transaction_id,request_id,content_digest,shop,shop_key,currency) VALUES('${ledger}','${payment}','${request}',${digest},'Shop','shop','CAD')`;
const line=(more:Record<string,string>={})=>{
  const row={ledger_id:"'personal'",transaction_id:"'owner-tx-1'",position:'1',printed:"'TEA'",printed_key:"'tea'",name:"'TEA'",kind:"'drink'",food_group:'NULL',quantity:'NULL',unit:'NULL',amount_minor:'200',currency:"'CAD'",name_source:"'printed'",sure:'0',...more};
  return `INSERT INTO receipt_items(${Object.keys(row)}) VALUES(${Object.values(row)})`;
};
const payment=(id:string,source:string,status:string,more:{amount?:number;date?:string}={})=>`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
  VALUES('${id}','personal','owner-account','${more.date??'2026-11-20'}','Shop',${more.amount??-500},'CAD','Food','expense','${status}','${source}','${id}')`;

describe('migration 0048 on a database that is in use',()=>{
  it('changes no payment, lets the older Worker go on, and serves both apps',async()=>{
    const fixture=await createD1Fixture(currentMigrationNames.filter(name=>name<'0048'));
    try {
      const {db}=fixture,{env,tokens}=await seedRouteTenants(db);
      await provisionWebOwner(db);
      const before=(await db.prepare('SELECT * FROM transactions ORDER BY id').all()).results;
      await applyMigrations(db,currentMigrationNames);
      expect((await db.prepare('SELECT * FROM transactions ORDER BY id').all()).results).toEqual(before);
      // These are the writes of a Worker that knows nothing of receipts.
      await db.batch([db.prepare(payment('older','manual','confirmed')),db.prepare("UPDATE transactions SET note='x' WHERE id='older'"),db.prepare("DELETE FROM transactions WHERE id='older'")]);
      const body={requestId:'request-0000000001',transactionId:'owner-tx-1',shop:'Shop',items:[{printed:'TEA',amount:'2.00'}]};
      const web={web:'fixture-verified-owner'},phone={token:tokens.get('owner')!},service={...env,...VERIFIED_WEB_ENV,AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32)};
      const send=(identity:typeof web|typeof phone|{token:string},path:string,...rest:[string?,unknown?])=>callRoute(service,routeRequest(('web' in identity?'/api/analysis':'/api/mobile/v1/analysis')+path,identity,...rest));
      expect((await send(phone,'/receipt-items','POST',body)).status).toBe(201);
      expect((await send(web,'/receipt-items','POST',body)).status).toBe(201);
      for(const identity of [web,phone])expect((await send(identity,'/receipt-items','POST',{...body,requestId:'request-0000000002'})).status).toBe(409);
      expect((await send(web,'/receipt-items/name','POST',{transactionId:'owner-tx-1',position:1,name:'Green tea'})).status).toBe(200);
      const [onWeb,onPhone,elsewhere]=await Promise.all([web,phone,{token:tokens.get('second')!}].map(async identity=>(await send(identity,'/receipt-items?transactionId=owner-tx-1')).json()));
      expect(onPhone).toEqual(onWeb);
      expect(onWeb).toMatchObject({receipt:{items:[{name:'Green tea',amountMinor:200}]}});
      expect(elsewhere).toEqual({receipt:null});
      const names=await send(phone,'/receipt-items/names','POST',{transactionId:'owner-tx-1',requestId:'request-0000000003'});
      expect(await names.json()).toMatchObject({result:'nothing'});
      expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
    }finally{await fixture.dispose();}
  },60000);
});

describe('the rules of the new tables',()=>{
  let fixture:ReturnType<typeof createSqliteD1Fixture>,db:D1Database;
  beforeEach(async()=>{fixture=createSqliteD1Fixture();({db}=fixture);await seedTenants(db);});
  afterEach(()=>fixture.close());
  const owner=()=>db.prepare("SELECT transaction_id FROM payment_receipts WHERE ledger_id='personal'").first('transaction_id');
  const saved=async(id:string)=>{fixture.exec(receipt('personal',id));fixture.exec(line({transaction_id:`'${id}'`}));};

  it('ties a receipt to a payment of its own ledger',async()=>{
    for(const [ledger,id] of [['second-ledger','owner-tx-1'],['personal','second-tx-1'],['personal','none']])expect(()=>fixture.exec(receipt(ledger,id))).toThrow('receipt ledger mismatch');
    await saved('owner-tx-1');
    expect(()=>fixture.exec("UPDATE payment_receipts SET transaction_id='second-tx-1'")).toThrow('receipt ledger mismatch');
    expect(()=>fixture.exec("UPDATE payment_receipts SET ledger_id='second-ledger'")).toThrow('receipt ledger mismatch');
    expect(()=>fixture.exec(line({ledger_id:"'second-ledger'",position:'2'}))).toThrow(/foreign key/i);
  });
  it.each<[string,Record<string,string>]>([['a position past 120',{position:'121'}],['an unknown kind',{kind:"'toy'"}],['a food group for soap',{kind:"'household'",food_group:"'fruit'"}],['no quantity left',{quantity:'0'}],
    ['a unit without a quantity',{unit:"'kg'"}],['an amount with cents of cents',{amount_minor:'1.5'}],['an unknown source',{name_source:"'web'"}],['an empty line',{printed:"' '"}],['a currency nobody knows',{currency:"'XXQ'"}]])('refuses %s',(_,more)=>{
    fixture.exec(receipt('personal','owner-tx-1'));
    expect(()=>fixture.exec(line(more))).toThrow(/constraint/i);
  });
  it('goes with its payment and with its ledger',async()=>{
    await saved('owner-tx-1');
    fixture.exec("DELETE FROM transactions WHERE id='owner-tx-1'");
    expect(await db.prepare('SELECT count(*) AS n FROM receipt_items').first('n')).toBe(0);
    fixture.exec("INSERT INTO users(id) VALUES('third'); INSERT INTO ledgers(id,user_id) VALUES('third-ledger','third'); INSERT INTO receipt_names(ledger_id,shop_key,printed_key,name,kind,source,sure) VALUES('third-ledger','shop','tea','Tea','drink','ai',1); DELETE FROM ledgers WHERE id='third-ledger'");
    expect(await db.prepare('SELECT count(*) AS n FROM receipt_names').first('n')).toBe(0);
  });
  it('moves to the statement row when the bank alert is removed',async()=>{
    fixture.exec(payment('alert','alert','needs_review'));fixture.exec(payment('statement','statement','confirmed'));
    await saved('alert');
    // The link tables only need the columns the move reads, so their other rules are off here.
    fixture.exec(`PRAGMA foreign_keys=OFF; PRAGMA ignore_check_constraints=ON; DROP TRIGGER transaction_override_confirmed_alert; DROP TRIGGER IF EXISTS alert_event_links_same_scope; DROP TRIGGER IF EXISTS alert_event_links_ledger_scope_insert; DROP TRIGGER IF EXISTS transaction_source_records_ledger_scope_insert;
      INSERT INTO transaction_source_records(id,ledger_id,source_kind,identity_key,transaction_id,account_id,event_id,content_digest) VALUES('s','personal','alert','k','alert','owner-account','event','d');
      INSERT INTO alert_event_links(id,ledger_id,from_event_id,to_transaction_id,relation,evidence_basis,revision) VALUES('l','personal','event','statement','confirms','user_review',1); PRAGMA foreign_keys=ON;`);
    fixture.exec("DELETE FROM transactions WHERE id='alert'");
    expect(await owner()).toBe('statement');
    expect(await db.prepare('SELECT transaction_id FROM receipt_items').first('transaction_id')).toBe('statement');
  });
  it('moves from an early bank payment to its final one, and only when there is no doubt',async()=>{
    fixture.exec(payment('early','lunchflow','provisional'));fixture.exec(payment('final','lunchflow','confirmed',{date:'2026-11-22'}));fixture.exec(payment('other','lunchflow','confirmed',{amount:-700}));
    await saved('early');
    fixture.exec("DELETE FROM transactions WHERE id='early'");
    expect(await owner()).toBe('final');
    fixture.exec("UPDATE transactions SET status='provisional' WHERE id='final'");
    fixture.exec(payment('one','lunchflow','confirmed'));fixture.exec(payment('two','lunchflow','confirmed'));
    fixture.exec("DELETE FROM transactions WHERE id='final'");
    expect(await owner()).toBeNull();
  });
  it('never moves a receipt to a same-amount payment of another shop',async()=>{
    fixture.exec("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES('early','personal','owner-account','2026-11-20','Tim Hortons',-500,'CAD','Food','expense','provisional','lunchflow','fp-early')");
    fixture.exec("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES('final','personal','owner-account','2026-11-22','Shoppers Drug Mart',-500,'CAD','Food','expense','confirmed','lunchflow','fp-final')");
    fixture.exec(receipt('personal','early'));
    fixture.exec(line({transaction_id:"'early'"}));
    fixture.exec("DELETE FROM transactions WHERE id='early'");
    expect(await owner()).toBeNull();
    expect(await db.prepare('SELECT count(*) AS n FROM receipt_items').first('n')).toBe(0);
  });
  it('moves an early receipt only to the same merchant final payment',async()=>{
    fixture.exec("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES('early2','personal','owner-account','2026-11-20','Tim Hortons',-500,'CAD','Food','expense','provisional','lunchflow','fp-early2')");
    fixture.exec("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES('final2','personal','owner-account','2026-11-22','Tim Hortons',-500,'CAD','Food','expense','confirmed','lunchflow','fp-final2')");
    fixture.exec(receipt('personal','early2'));
    fixture.exec(line({transaction_id:"'early2'"}));
    fixture.exec("DELETE FROM transactions WHERE id='early2'");
    expect(await owner()).toBe('final2');
  });
});
