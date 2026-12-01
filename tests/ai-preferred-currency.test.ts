import {expect,it} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {saveAiConfiguration} from '../worker/ai-store';
import {previewAiAnalysis} from '../worker/ai-analysis';
import {computeFxSnapshotDigest} from '../worker/ledger-reports';

it('uses the preferred currency and transaction lock dates, with missing sources disclosed',async()=>{
  const f=createSqliteD1Fixture(),context={userId:'owner',ledgerId:'personal'};
  try {
    await f.db.prepare("UPDATE ledger_preferences SET preferred_currency='CAD' WHERE ledger_id='personal'").run();
    for(const currency of ['CAD','USD','CNY']) {
      await f.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES(?,?,'Bank',?,'chequing','connected','personal')").bind(currency,currency,currency).run();
    }
    const rows=[
      ['base','2026-10-01','2026-10-01','CAD','Grocer',-6000],
      ['usd','2026-10-02','2026-10-02','USD','Walmart',-4000],
      ['missing','2026-10-02','2026-10-02','CNY','Unrated store',-20000],
      ['prior','2026-09-01','2026-09-01','CAD','Grocer',-3000],
    ];
    for(const [id,date,locked,currency,merchant,amount] of rows) {
      await f.db.prepare("INSERT INTO transactions(id,account_id,date,fx_lock_date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES(?,?,?,?,?,?,?,'Food','expense','confirmed','manual',?,'personal')").bind(id,currency,date,locked,merchant,amount,currency,id).run();
    }
    const date='2026-10-02',rates=JSON.stringify({CAD:'1.50',USD:'0.75'});
    await f.db.prepare("INSERT INTO fx_rate_snapshots(requested_date,effective_date,provider,rates_json,content_digest,fetched_at) VALUES(?,?,'frankfurter',?,?,?)").bind(date,date,rates,await computeFxSnapshotDigest(date,rates),date).run();
    await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'key'},{secret:'ab'.repeat(32),appOrigin:'https://ledger.example'});
    const result=await previewAiAnalysis(f.db,context,{
      provider:'openai',from:'2026-10-01',to:'2026-10-10',mode:'ledger',detail:false,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns:'local',
    });
    expect(result).toMatchObject({
      reportingCurrency:'CAD',
      comparison:{currencies:[{currency:'CAD',currentMinor:14000,previousMinor:3000,changes:[]}]},
      merchants:[{currency:'CAD',topSpending:[{merchant:'Walmart',amountMinor:8000},{merchant:'Grocer',amountMinor:6000}]}],
      fx:{current:[
        {currency:'CNY',sourceMinor:0,convertedMinor:0,excludedCount:1},
        {currency:'USD',sourceMinor:4000,convertedMinor:8000,excludedCount:0},
      ],previous:[]},
    });
  }finally{f.close();}
});
