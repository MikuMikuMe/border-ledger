import {describe,expect,it,vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {listAiConfigurations,readAiAnalysisPreferences,saveAiConfiguration,updateAiAnalysisPreferences} from '../worker/ai-store';
import {previewAiAnalysis,runAiAnalysisChat,runAiMerchantAliasSuggestions} from '../worker/ai-analysis';

const context={userId:'owner',ledgerId:'personal'}, secret='ab'.repeat(32), origin='https://ledger.example';

describe('AI analysis preferences and conversation',()=>{
  it('persists display choices per ledger and rejects stale updates',async()=>{
    const f=createSqliteD1Fixture();
    try {
      const initial=await readAiAnalysisPreferences(f.db,context);
      expect(initial).toEqual({merchantSummary:false,transactionDetails:false,revision:1});
      const saved=await updateAiAnalysisPreferences(f.db,context,{merchantSummary:true,transactionDetails:true,expectedRevision:1});
      expect(saved).toMatchObject({merchantSummary:true,transactionDetails:true,revision:2});
      expect(await readAiAnalysisPreferences(f.db,context)).toEqual(saved);
      await expect(updateAiAnalysisPreferences(f.db,context,{merchantSummary:false,transactionDetails:true,expectedRevision:1})).rejects.toThrow('changed');
    } finally {f.close();}
  });

  it('answers bounded follow-up questions only after the reviewed run is confirmed',async()=>{
    const f=createSqliteD1Fixture();
    try {
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const};
      const preview=await previewAiAnalysis(f.db,context,selection);
      const sent:string[]=[];
      const fetcher:typeof fetch=async(_url,init)=>{sent.push(String(init?.body));return Response.json({choices:[{message:{content:'Your largest category was Food.'}}]});};
      const request={...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const,messages:[{role:'user' as const,content:'What changed this month?'}]};
      expect(await runAiAnalysisChat(f.db,context,request,{secret,origin,fetcher})).toMatchObject({analysis:'Your largest category was Food.'});
      await expect(runAiAnalysisChat(f.db,context,{...request,consentMode:undefined},{secret,origin,fetcher})).rejects.toThrow('Confirm sharing with this provider');
      expect(sent).toHaveLength(1);
      expect(JSON.parse(sent[0]).messages[0].content).toContain('What changed this month?');
      await expect(runAiAnalysisChat(f.db,context,{...request,confirmed:false},{secret,origin,fetcher})).rejects.toThrow('Confirm');
      await expect(runAiAnalysisChat(f.db,context,{...request,messages:Array.from({length:13},()=>({role:'user' as const,content:'x'}))},{secret,origin,fetcher})).rejects.toThrow('twelve');
    } finally {f.close();}
  });

  it('returns only known merchant names for an explicitly consented alias suggestion',async()=>{
    const f=createSqliteD1Fixture();
    try {
      await f.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Account','Bank','CAD','chequing','connected','personal')").run();
      await f.db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES
        ('metro','acct','2026-10-03','Metro',-3000,'CAD','Food','expense','confirmed','manual','metro','personal'),
        ('metro-inc','acct','2026-10-05','Metro Inc',-5000,'CAD','Food','expense','confirmed','manual','metro-inc','personal')`).run();
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const provider=(await listAiConfigurations(f.db,context)).find(item=>item.provider==='openai')!;
      const fetcher:typeof fetch=async()=>Response.json({choices:[{message:{content:'[{"alias":"Metro Inc","canonical":"Metro"},{"alias":"Unknown","canonical":"Metro"}]'}}]});
      await expect(runAiMerchantAliasSuggestions(f.db,context,{provider:'openai',configurationRevision:provider.revision,confirmed:true,consentMode:'provider'},{secret,origin,fetcher})).resolves.toEqual({suggestions:[{alias:'Metro Inc',canonical:'Metro'}]});
    } finally {f.close();}
  });

  it('discards merchant alias suggestions when consent or revision changes mid-flight',async()=>{
    const mutations=[
      {name:'sharing revoked',sql:"UPDATE ai_credentials SET sharing_confirmed=0 WHERE ledger_id='personal' AND user_id='owner' AND provider='openai'",pattern:'Confirm sharing with this provider'},
      {name:'revision rotated',sql:"UPDATE ai_credentials SET revision='rotated' WHERE ledger_id='personal' AND user_id='owner' AND provider='openai'",pattern:'settings changed'},
      {name:'authority revoked',sql:"UPDATE users SET status='suspended' WHERE id='owner'",pattern:'Provider is unavailable'},
    ] as const;
    for(const {name,sql,pattern} of mutations){
      const f=createSqliteD1Fixture();
      try {
        await f.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Account','Bank','CAD','chequing','connected','personal')").run();
        await f.db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES
          ('metro','acct','2026-10-03','Metro',-3000,'CAD','Food','expense','confirmed','manual','metro','personal'),
          ('metro-inc','acct','2026-10-05','Metro Inc',-5000,'CAD','Food','expense','confirmed','manual','metro-inc','personal')`).run();
        await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
        const provider=(await listAiConfigurations(f.db,context)).find(item=>item.provider==='openai')!;
        const fetcher:typeof fetch=async()=>{
          await f.db.prepare(sql).run();
          return Response.json({choices:[{message:{content:'[{"alias":"Metro Inc","canonical":"Metro"}]'}}]});
        };
        await expect(runAiMerchantAliasSuggestions(f.db,context,{provider:'openai',configurationRevision:provider.revision,confirmed:true,consentMode:'provider'},{secret,origin,fetcher}),name).rejects.toThrow(pattern);
      } finally {f.close();}
    }
  });
});
