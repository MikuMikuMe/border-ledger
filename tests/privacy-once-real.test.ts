import {describe,expect,it,vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {handleAiApi} from '../worker/ai-http';
import {saveAiConfiguration,listAiConfigurations} from '../worker/ai-store';
import {readOcrConfiguration} from '../worker/receipt-ocr-settings';
import {createAiConsentStore} from '../shared/ai-consent';
import {mayUseAi} from '../shared/ai-consent-ui';
import {usePulseFixture} from './helpers/pulse-preferences';
import {OWNER_LEDGER} from './helpers/tenants';

const fixture=usePulseFixture();
const secret='ab'.repeat(32),origin='https://ledger.example';
const labels={title:'Allow AI?',message:'OpenAI will receive what you choose to use here. It may charge for its answers. You can switch this off in Settings.',allow:'Allow',cancel:'Cancel'};

function fetcherForReceipt(){
  return vi.fn(async()=>Response.json({choices:[{message:{content:'{"merchant":"Shop","date":null,"amount":"12.50","currency":null}'}}]}));
}
async function saveKey(model='test'){
  await saveAiConfiguration(fixture.db,OWNER_LEDGER,{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model,credential:'test-key'},{secret,appOrigin:origin});
  const [config]=await listAiConfigurations(fixture.db,OWNER_LEDGER);
  return config;
}
async function receipt(fetcher:typeof fetch,revision:string){
  return handleAiApi(new Request(origin+'/api/analysis/receipt',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'openai',configurationRevision:revision,text:'SHOP TOTAL 12.50',confirmed:true})}),{db:fixture.db,context:OWNER_LEDGER,root:'/api/analysis',env:{secret,origin,fetcher}});
}

describe('one yes for AI, against the real worker',()=>{
  it('receipt text: no asks once naming OpenAI, yes sends once, second use asks nothing',async()=>{
    const config=await saveKey();
    const fetcher=fetcherForReceipt();
    const {web,android}=fixture.clients();
    const store=createAiConsentStore(web);
    let prompts=0;
    const no=await mayUseAi(store,{provider:'openai',revision:config.revision,prompt:async()=>{prompts++;return false;},labels});
    expect(no).toBe(false);expect(prompts).toBe(1);
    expect((await receipt(fetcher,config.revision))?.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    const yes=await mayUseAi(store,{provider:'openai',revision:config.revision,prompt:async()=>{prompts++;expect(labels.message).toContain('OpenAI');return true;},labels});
    expect(yes).toBe(true);expect(prompts).toBe(2);
    expect((await receipt(fetcher,config.revision))?.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(1);
    // a yes given here counts on Android too (same store/server row)
    const androidStore=createAiConsentStore(android);
    const again=await mayUseAi(androidStore,{provider:'openai',revision:config.revision,prompt:async()=>{prompts++;return false;},labels});
    expect(again).toBe(true);expect(prompts).toBe(2);
    expect((await receipt(fetcher,config.revision))?.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
    // switched off in Settings -> blocked, nothing sent
    const off=createAiConsentStore(web);
    await off.save({provider:'openai',revision:config.revision}).catch(()=>{});
    await fixture.db.prepare("UPDATE pulse_sharing SET merchant_summary=0,transaction_details=0 WHERE provider='openai'").run();
    expect((await receipt(fetcher,config.revision))?.status).toBe(400);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('saving the yes fails: error surfaces and nothing is sent',async()=>{
    const config=await saveKey();
    const fetcher=fetcherForReceipt();
    const badStore={allowed:async()=>false,save:async()=>{throw new Error('save failed');}};
    await expect(mayUseAi(badStore as never,{provider:'openai',revision:config.revision,prompt:async()=>true,labels})).rejects.toThrow('save failed');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('Microsoft image scan works after the yes with no chat key',async()=>{
    const azureEndpoint='https://receipts.cognitiveservices.azure.com',azureKey='shared-key';
    const routeEnv={secret,origin,azureEndpoint,azureKey};
    const saved=await handleAiApi(new Request(origin+'/api/analysis/ocr/configuration',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'azure',endpoint:'',model:'',credential:''})}),{db:fixture.db,context:OWNER_LEDGER,root:'/api/analysis',env:routeEnv});
    expect(saved?.status).toBe(200);
    const config=await readOcrConfiguration(fixture.db,OWNER_LEDGER);
    const location=azureEndpoint+'/documentintelligence/documentModels/prebuilt-receipt/analyzeResults/123e4567-e89b-12d3-a456-426614174000?api-version=2024-11-30';
    const fetcher=vi.fn().mockResolvedValueOnce(new Response(null,{status:202,headers:{'operation-location':location}})).mockResolvedValueOnce(Response.json({status:'succeeded',analyzeResult:{documents:[{fields:{MerchantName:{valueString:'Store'},Total:{content:'USD 12.50',valueCurrency:{amount:12.50}}}}]}})).mockResolvedValueOnce(new Response(null,{status:204}));
    const body={configurationRevision:config!.revision,image:'/9j/2Q==',contentType:'image/jpeg',text:'STORE\nTOTAL 12.50',confirmed:true};
    const scan=()=>handleAiApi(new Request(origin+'/api/analysis/ocr/scan',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{db:fixture.db,context:OWNER_LEDGER,root:'/api/analysis',env:{...routeEnv,fetcher}});
    expect((await scan())?.status).toBe(400);expect(fetcher).not.toHaveBeenCalled();
    const {web}=fixture.clients();
    const store=createAiConsentStore(web);
    let prompts=0;
    const msLabels={...labels,message:'Microsoft will receive what you choose to use here. It may charge for its answers. You can switch this off in Settings.'};
    const yes=await mayUseAi(store,{provider:'azure',revision:config!.revision,prompt:async()=>{prompts++;return true;},labels:msLabels});
    expect(yes).toBe(true);expect(prompts).toBe(1);
    const row=await fixture.db.prepare("SELECT provider,merchant_summary,transaction_details FROM pulse_sharing WHERE provider='azure'").first();
    expect(row).toMatchObject({provider:'azure',merchant_summary:1,transaction_details:1});
    expect((await scan())?.status).toBe(200);expect(fetcher).toHaveBeenCalledTimes(3);
    const again=await mayUseAi(store,{provider:'azure',revision:config!.revision,prompt:async()=>{prompts++;return false;},labels:msLabels});
    expect(again).toBe(true);expect(prompts).toBe(1);
  });

  it('pulse purchase/icon/shop preview is refused without the saved yes and allowed after it',async()=>{
    const config=await saveKey('gpt-6-luna');
    const {web}=fixture.clients();
    const preview=async(change:unknown)=>{
      const response=await fixture.request('web',{version:1,operation:'preview',change});
      return response.json();
    };
    const purchase={kind:'text',provider:'openai',purchase:'Paid Metro for lunch'};
    expect(((await preview(purchase)) as {code?:string}).code).toBeDefined();
    const store=createAiConsentStore(web);
    await mayUseAi(store,{provider:'openai',revision:config.revision,prompt:async()=>true,labels});
    expect(((await preview(purchase)) as {operation?:string}).operation).toBe('preview');
    await fixture.db.prepare("INSERT INTO categories(ledger_id,name,name_key,archived) VALUES('personal','Rent','rent',0)").run();
    await fixture.db.prepare("INSERT INTO category_identities(ledger_id,name,category_id,backfill_version) VALUES('personal','Rent','rent',1)").run();
    const icon={kind:'tool',provider:'openai',tool:'icon_suggestion',concept:'House',target:{categoryId:'rent',revision:0}};
    const iconReply=await preview(icon);
    expect(((iconReply) as {operation?:string}).operation).toBe('preview');
    const shop={kind:'tool',provider:'openai',tool:'web_search',name:'Page One',region:'Canada',topic:'history',purpose:'learn'};
    expect(((await preview(shop)) as {operation?:string}).operation).toBe('preview');
  });
});
