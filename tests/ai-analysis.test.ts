import {describe,expect,it,vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {saveAiConfiguration,setAiSharing,removeAiConfiguration} from '../worker/ai-store';
import {previewAiAnalysis,runAiAnalysis} from '../worker/ai-analysis';
import {readBudgetState,saveBudgetMode,saveTrackingPlan} from '../worker/budget-planning-store';
import {configureBudget,setBudgetAllocation} from '../worker/budget-store';
const context={userId:'owner',ledgerId:'personal'}, secret='ab'.repeat(32),origin='https://ledger.example';
describe('analysis consent',()=>{
  it('sends an explicitly confirmed request directly to the official provider',async()=>{
    const f=createSqliteD1Fixture();const fetcher=vi.fn(async()=>Response.json({choices:[{message:{content:'advice'}}]}));vi.stubGlobal('fetch',fetcher);
    try {
      await saveAiConfiguration(f.db,context,{provider:'deepseek',endpoint:'https://api.deepseek.com/chat/completions',model:'deepseek-chat',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const selection={provider:'deepseek' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const};
      const preview=await previewAiAnalysis(f.db,context,selection);
      expect(fetcher).not.toHaveBeenCalled();
      expect(await runAiAnalysis(f.db,context,{...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin})).toMatchObject({analysis:'advice'});
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {vi.unstubAllGlobals();f.close();}
  });
  it('requires matching preview, honors the sharing switch and sends only on request',async()=>{
    const f=createSqliteD1Fixture();try {
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const};
      const preview=await previewAiAnalysis(f.db,context,selection);
      const fetcher=vi.fn(async()=>Response.json({choices:[{message:{content:'advice'}}]}));
      expect(fetcher).not.toHaveBeenCalled();
      expect(await runAiAnalysis(f.db,context,{...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher})).toMatchObject({analysis:'advice'});
      await expect(runAiAnalysis(f.db,context,{...selection,detail:true,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher})).rejects.toThrow();
      await setAiSharing(f.db,context,true);
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test2',credential:'replacement'},{secret,appOrigin:origin});
      await expect(runAiAnalysis(f.db,context,{...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher})).rejects.toThrow();
      expect(fetcher).toHaveBeenCalledTimes(1);
    }finally{f.close();}
  });
  it('keeps transaction identifiers out of aggregate budget previews',async()=>{
    const f=createSqliteD1Fixture();try {
      await configureBudget(f.db,context,'CAD','2026-10');
      await setBudgetAllocation(f.db,context,{month:'2026-10',category:'Food',assignedMinor:100});
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const preview=await previewAiAnalysis(f.db,context,{provider:'openai',from:'2026-10-01',to:'2026-10-31',detail:false,mode:'budget'});
      expect(JSON.stringify(preview)).not.toContain('missingTransactionIds');
      expect(JSON.stringify(preview)).toContain('missingRateCount');
    }finally{f.close();}
  });
  it('previews only the active budget and blocks a changed plan before sending',async()=>{
    const f=createSqliteD1Fixture();
    try{
      await configureBudget(f.db,context,'CAD','2026-10');
      const plan={category:'Dining',month:'2026-10'};
      await setBudgetAllocation(f.db,context,{...plan,assignedMinor:100});
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-10',detail:false,mode:'budget' as const};
      const before=await previewAiAnalysis(f.db,context,selection);
      const revision=async()=>(await readBudgetState(f.db,context)).revision;
      await saveTrackingPlan(f.db,context,{...plan,direction:'expense',plannedMinor:50000,expectedRevision:await revision(),operationId:'plan'});
      await saveBudgetMode(f.db,context,{mode:'tracking',expectedRevision:await revision(),operationId:'mode'});
      const current=await previewAiAnalysis(f.db,context,selection);
      expect(current.summary.budget).toMatchObject({mode:'tracking',summary:{plannedExpenseMinor:50000}});
      expect(JSON.stringify(current.summary.budget)).not.toMatch(/assignedMinor|cashMinor|missingTransactionIds/);
      const fetcher=vi.fn(async()=>Response.json({choices:[{message:{content:'test'}}]}));
      const request={...selection,configurationRevision:current.configurationRevision,confirmed:true,consentMode:'provider' as const};
      await expect(runAiAnalysis(f.db,context,{...request,budgetRevision:before.budgetRevision},{secret,origin,fetcher})).rejects.toThrow(/udget/);
      await expect(runAiAnalysis(f.db,context,request,{secret,origin,fetcher})).rejects.toThrow('Update the app to analyze this budget.');
      expect(fetcher).not.toHaveBeenCalled();
      await runAiAnalysis(f.db,context,{...request,budgetRevision:current.budgetRevision},{secret,origin,fetcher});
      expect(fetcher).toHaveBeenCalledOnce();
      const reply=async()=>{
        await saveBudgetMode(f.db,context,{mode:'envelope',expectedRevision:await revision(),operationId:'return'});
        return Response.json({choices:[{message:{content:'obsolete'}}]});
      };
      await expect(runAiAnalysis(f.db,context,{...request,budgetRevision:current.budgetRevision},{secret,origin,fetcher:reply})).rejects.toThrow(/udget/);
    }finally{f.close();}
  });
  it('sends grouped income in both modes and grouped transfers only in ledger mode',async()=>{
    const f=createSqliteD1Fixture();
    try {
      await configureBudget(f.db,context,'CAD','2026-10');
      await f.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Account','Bank','CAD','chequing','connected','personal')").run();
      await f.db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES
        ('pay1','acct','2026-10-03','Employer',2000,'CAD','Pay','income','confirmed','manual','pay1','personal'),
        ('pay2','acct','2026-10-05','Employer',1000,'CAD','Pay','income','confirmed','manual','pay2','personal'),
        ('transfer','acct','2026-10-05','Transfer',-500,'CAD','Transfers','transfer','confirmed','manual','transfer','personal')`).run();
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const sent:string[]=[];
      const fetcher:typeof fetch=async(_url,init)=>{
        sent.push(String(init?.body));
        return Response.json({choices:[{message:{content:'advice'}}]});
      };
      const income={category:'Pay',currency:'CAD',kind:'income',amount:'30.00',count:2};
      const transfer={category:'Transfers',currency:'CAD',kind:'transfer',amount:'-5.00',count:1};

      for(const mode of ['ledger','budget'] as const) {
        const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-10',detail:false,mode};
        const preview=await previewAiAnalysis(f.db,context,selection);
        await runAiAnalysis(f.db,context,{...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher});
        const body=JSON.parse(sent.at(-1)!);
        const payload=JSON.parse(body.messages[0].content.split('\n').at(-1));
        expect(payload.ledger.groups).toEqual(mode==='ledger'?[income,transfer]:[income]);
        expect('budget' in payload).toBe(mode==='budget');
      }
      expect(sent).toHaveLength(2);
    } finally {f.close();}
  });
  it('rejects a stale preview after a provider is removed and recreated',async()=>{
    const f=createSqliteD1Fixture();try {
      const original={provider:'openai' as const,endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true};
      await saveAiConfiguration(f.db,context,original,{secret,appOrigin:origin});
      const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const};
      const preview=await previewAiAnalysis(f.db,context,selection);
      await removeAiConfiguration(f.db,context,'openai');
      await saveAiConfiguration(f.db,context,{...original,model:'new-model'},{secret,appOrigin:origin,allowedHosts:'other.example.com'});
      const fetcher=vi.fn(async()=>Response.json({choices:[{message:{content:'advice'}}]}));
      await expect(runAiAnalysis(f.db,context,{...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher})).rejects.toThrow('settings changed');
      expect(fetcher).not.toHaveBeenCalled();
    }finally{f.close();}
  });
  it('sends transaction details only after sharing is enabled and explicitly selected',async()=>{
    const f=createSqliteD1Fixture();try {
      await f.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Account','Bank','CAD','chequing','connected','personal')").run();
      await f.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id,note) VALUES('tx','acct','2026-10-05','Private Merchant',-500,'CAD','Food','expense','confirmed','manual','fp','personal','Private Note')").run();
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin});
      const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const};
      const sent:string[]=[];const fetcher:typeof fetch=async(_url,init)=>{sent.push(String(init?.body));return Response.json({choices:[{message:{content:'advice'}}]});};
      const aggregate=await previewAiAnalysis(f.db,context,selection);
      await runAiAnalysis(f.db,context,{...selection,configurationRevision:aggregate.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher});
      expect(sent[0]).not.toContain('Private Merchant');expect(sent[0]).not.toContain('Private Note');
      await setAiSharing(f.db,context,true);
      const detailed={...selection,detail:true};const preview=await previewAiAnalysis(f.db,context,detailed);
      await runAiAnalysis(f.db,context,{...detailed,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher});
      expect(sent[1]).toContain('Private Merchant');expect(sent[1]).toContain('Private Note');
    }finally{f.close();}
  });
  it('rejects runAiAnalysis without provider consent or stored sharing confirmation',async()=>{
    const f=createSqliteD1Fixture();try {
      await saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'test-key'},{secret,appOrigin:origin});
      const selection={provider:'openai' as const,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger' as const};
      const preview=await previewAiAnalysis(f.db,context,selection);
      const fetcher=vi.fn(async()=>Response.json({choices:[{message:{content:'advice'}}]}));
      await expect(runAiAnalysis(f.db,context,{...selection,configurationRevision:preview.configurationRevision,confirmed:true},{secret,origin,fetcher})).rejects.toThrow('Confirm sharing with this provider');
      await expect(runAiAnalysis(f.db,context,{...selection,configurationRevision:preview.configurationRevision,confirmed:true,consentMode:'provider' as const},{secret,origin,fetcher})).rejects.toThrow('Confirm sharing with this provider');
      expect(fetcher).not.toHaveBeenCalled();
    }finally{f.close();}
  });
  it('rejects custom hosts even if previously approved',async()=>{
    const f=createSqliteD1Fixture();try {
      await expect(saveAiConfiguration(f.db,context,{provider:'openai',endpoint:'https://custom.example.com/v1/chat/completions',model:'test',credential:'test-key',sharingConfirmed:true},{secret,appOrigin:origin,allowedHosts:'custom.example.com'})).rejects.toThrow('not approved');
    }finally{f.close();}
  });
});
