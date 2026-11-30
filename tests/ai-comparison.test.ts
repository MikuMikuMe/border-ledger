import {expect,it} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {saveAiConfiguration} from '../worker/ai-store';
import {previewAiAnalysis} from '../worker/ai-analysis';
it('includes only aggregate prior calendar month data for a full month',async()=>{
 const f=createSqliteD1Fixture(),context={userId:'owner',ledgerId:'personal'};
 try {
  await f.db.prepare("INSERT INTO accounts(id,name,institution,kind,status,currency,ledger_id) VALUES('a','Cash','Bank','chequing','connected','CAD','personal')").run();
  await f.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES('t','a','2026-09-10','Private merchant',-500,'CAD','Food','expense','confirmed','manual','f','personal')").run();
  await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'key'},{secret:'ab'.repeat(32),appOrigin:'https://ledger.example'});
  const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const,comparePreviousMonth:true};
  const result=await previewAiAnalysis(f.db,context,selection);
  expect(result.summary).toMatchObject({previousPeriod:{from:'2026-09-01',to:'2026-09-30',groups:[{category:'Food',currency:'CAD',amountMinor:500}]}});
  expect(JSON.stringify(result.summary)).not.toContain('Private merchant');
  const legacy=await previewAiAnalysis(f.db,context,{...selection,comparePreviousMonth:undefined});
  expect(legacy.summary.previousPeriod).toBeNull();
 }finally{f.close();}
});
