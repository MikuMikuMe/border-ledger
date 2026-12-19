import {expect,it} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {saveAiConfiguration} from '../worker/ai-store';
import {previewAiAnalysis,runAiAnalysis} from '../worker/ai-analysis';

it('ranks spending and dining from confirmed purchases and only shares named totals on opt-in',async()=>{
  const f=createSqliteD1Fixture();
  const context={userId:'owner',ledgerId:'personal'}, secret='ab'.repeat(32),origin='https://ledger.example';
  try {
    await f.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('a','Private account','Bank','CAD','chequing','connected','personal')").run();
    const rows=[
      ['Walmart','Groceries','expense','confirmed',-20000],
      ['  WALMART  ','Groceries','refund','confirmed',5000],
      ['Harbour Cafe','Dining','expense','confirmed',-2500],
      ['harbour  cafe','Dining','expense','confirmed',-1500],
      ['Other Restaurant','Dining','expense','confirmed',-7000],
      ['Walmart','Groceries','expense','provisional',-80000],
      ['Private transfer','Dining','transfer','confirmed',-90000],
    ] as const;
    for(const [index,[merchant,category,kind,status,amount]] of rows.entries()) {
      await f.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id,note) VALUES(?,'a','2026-10-09',?,?,'CAD',?,?,?,'manual',?,'personal','Private note')")
        .bind('merchant-'+index,merchant,amount,category,kind,status,'merchant-'+index).run();
    }
    await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
    const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const,merchantPatterns:'local' as const};
    const preview=await previewAiAnalysis(f.db,context,selection);
    expect(preview).toMatchObject({merchants:[{
      currency:'CAD',
      topSpending:[{merchant:'Walmart',amountMinor:15000,payments:1},{merchant:'Other Restaurant',amountMinor:7000,payments:1},{merchant:'Harbour Cafe',amountMinor:4000,payments:2}],
      mostFrequent:{merchant:'Harbour Cafe',payments:2},
      frequentDining:{merchant:'Harbour Cafe',payments:2},
    }]});
    const sent:string[]=[];
    const fetcher:typeof fetch=async(_url,init)=>{
      sent.push(String(init?.body));
      return Response.json({choices:[{message:{content:'advice'}}]});
    };
    const confirmation={...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const};
    await runAiAnalysis(f.db,context,confirmation,{secret,origin,fetcher});
    expect(sent[0]).not.toContain('Walmart');
    expect(sent[0]).not.toContain('Harbour Cafe');
    const shared={...confirmation,merchantPatterns:'share' as const};
    const result=await runAiAnalysis(f.db,context,shared,{secret,origin,fetcher});
    expect(result).toMatchObject({merchants:preview.merchants});
    expect(sent[1]).toContain('Walmart');
    expect(sent[1]).toContain('Harbour Cafe');
    for(const excluded of ['Private note','Private account','Private transfer','2026-10-09']) expect(sent[1]).not.toContain(excluded);
  }finally{f.close();}
});
