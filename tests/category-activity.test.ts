import {describe,it,expect} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {seedTenants,OWNER_LEDGER} from './helpers/tenants';
import {readLedgerReport} from '../worker/ledger-reports';
import {readMobileTransactionPage} from '../worker/mobile-transactions';
describe('category activity dates',()=>{it('filters by category and inclusive date range before pagination',async()=>{
 const f=createSqliteD1Fixture();try{
  await seedTenants(f.db);await f.db.prepare("UPDATE transactions SET date='2026-09-30' WHERE id='owner-tx-2'").run();
  const page=await readMobileTransactionPage(f.db,OWNER_LEDGER,new URLSearchParams({category:'Food',from:'2026-10-01',to:'2026-10-31',limit:'1'}));
  expect(page.items.map(row=>row.id)).toEqual(['owner-tx-1']);expect(page.page.nextCursor).toBeNull();
  await expect(readMobileTransactionPage(f.db,OWNER_LEDGER,new URLSearchParams({from:'2026-02-30'}))).rejects.toThrow();
 }finally{f.close();}
});
it('scopes exact account IDs to the owner before date and cursor paging',async()=>{
 const f=createSqliteD1Fixture();try{
  await seedTenants(f.db);
  await f.db.prepare("INSERT INTO accounts(id,ledger_id,name,institution,currency,kind,status) SELECT 'sibling',ledger_id,name,institution,currency,kind,status FROM accounts WHERE id='owner-account'").run();
  await f.db.prepare("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) SELECT 'z',ledger_id,'sibling',date,merchant,amount_minor,currency,category,kind,status,source,'other' FROM transactions WHERE id='owner-tx-1'").run();
  const read=(accountId:string,cursor?:string)=>readMobileTransactionPage(f.db,OWNER_LEDGER,new URLSearchParams({accountId,category:'Food',from:'2026-10-24',to:'2026-10-24',limit:'1',...(cursor?{cursor}:{})}));
  const first=await read('owner-account');
  expect(first.items.map(row=>row.id)).toEqual(['owner-tx-2']);
  const next=await read('owner-account',first.page.nextCursor!);
  expect(next.items.map(row=>row.id)).toEqual(['owner-tx-1']);
  expect(next.page.nextCursor).toBeNull();
  expect((await read('second-account')).items).toEqual([]);
  expect((await read('sibling')).items.map(row=>row.id)).toEqual(['z']);
  await expect(readMobileTransactionPage(f.db,OWNER_LEDGER,new URLSearchParams('accountId=owner-account&accountId=sibling'))).rejects.toThrow();
  for(const invalid of ['', ' ', 'a'.repeat(257),'abc\n'])await expect(read(invalid)).rejects.toThrow();
 }finally{f.close();}
});
it('keeps the dated category feed broader than confirmed spending at a one-row page boundary',async()=>{
 const f=createSqliteD1Fixture();try{
  await seedTenants(f.db);
  await f.db.prepare("UPDATE transactions SET kind='transfer' WHERE id='owner-tx-2'").run();
  const range={category:'Food',from:'2026-10-24',to:'2026-10-24'};
  const totals=await readLedgerReport(f.db,OWNER_LEDGER,range);
  expect(totals.currencyTotals).toEqual([expect.objectContaining({currency:'CAD',confirmedMinorUnits:100,confirmedCount:1})]);
  const query=new URLSearchParams({...range,limit:'1'});
  const first=await readMobileTransactionPage(f.db,OWNER_LEDGER,query);
  expect(first.page.nextCursor).toBeTruthy();query.set('cursor',first.page.nextCursor!);
  const second=await readMobileTransactionPage(f.db,OWNER_LEDGER,query);
  expect([...first.items,...second.items].map(row=>row.kind).sort()).toEqual(['expense','transfer']);
  expect(second.page.nextCursor).toBeNull();
 }finally{f.close();}
});
it('keeps provisional activity available when the spending report omits it',async()=>{
 const f=createSqliteD1Fixture();try{
  await seedTenants(f.db);
  await f.db.prepare("UPDATE transactions SET status='provisional' WHERE id='owner-tx-2'").run();
  const range={category:'Food',from:'2026-10-24',to:'2026-10-24'};
  for(const includeProvisional of [false,true]){
   const report=await readLedgerReport(f.db,OWNER_LEDGER,{...range,includeProvisional});
   expect(report.currencyTotals[0]).toMatchObject({confirmedCount:1,provisionalCount:Number(includeProvisional)});
  }
  const page=await readMobileTransactionPage(f.db,OWNER_LEDGER,new URLSearchParams({...range,limit:'1',status:'provisional'}));
  expect(page.items.map(row=>row.id)).toEqual(['owner-tx-2']);
  expect(page.page.nextCursor).toBeNull();
 }finally{f.close();}
});
});
