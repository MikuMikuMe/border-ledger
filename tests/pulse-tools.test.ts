import {localeTags,systemMessage,translatorFor} from '../shared/i18n';
import {ToolFailure} from '../worker/pulse-tool-error';
import {readFileSync} from 'node:fs';
import {crc32,deflateSync} from 'node:zlib';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {callRoute,routeRequest,seedRouteTenants} from './helpers/tenant-routes';

const config={provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'gpt-6-luna',credential:'synthetic-key'};
const icon={kind:'tool',provider:'openai',tool:'image_generation',concept:'pump bottle'};
const search={kind:'tool',provider:'openai',tool:'web_search',name:'Metro',region:'Toronto',topic:'history'};
const url='https://www.metro.ca/about';
const source={type:'url',url};
const citation={type:'url_citation',start_index:0,end_index:5,url,title:'History'};
const lookup={type:'web_search_call',status:'completed',action:{type:'search',sources:[source]}};
const message={type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'Metro history',annotations:[citation]}]};
const reply=(...output:unknown[])=>({object:'response',model:config.model,status:'completed',output});
const outgoing=vi.fn(async(_url:unknown,_init?:RequestInit)=>Response.json(reply(lookup,message)));
let fixture:ReturnType<typeof createSqliteD1Fixture>;
let tenant:Awaited<ReturnType<typeof seedRouteTenants>>;
function call(body:unknown,path='/pulse',user='owner',signal?:AbortSignal) {
  const method=path==='/configuration'?'PUT':path===''?'GET':'POST';
  const request=routeRequest('/api/mobile/v1/analysis'+path,{token:tenant.tokens.get(user)!},method,method==='GET'?undefined:body);
  const env={...tenant.env,AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32)};
  return callRoute(env,signal?new Request(request,{signal}):request);
}
const preview=(change:unknown)=>call({version:1,operation:'preview',change});
async function approve(change:unknown) {
  const response=await preview(change);
  expect(response.status).toBe(200);
  const {proof,disclosure}=await response.json();
  expect(JSON.stringify(disclosure)).not.toContain(config.credential);
  return {approval:{version:1,operation:'confirm',change,consent:true,proof},disclosure};
}
beforeEach(async()=>{
  fixture=createSqliteD1Fixture();
  tenant=await seedRouteTenants(fixture.db);
  outgoing.mockClear();
  vi.stubGlobal('fetch',outgoing);
  expect((await call(config,'/configuration')).status).toBe(200);
  const list=await (await call({},'')).json() as {configurations:{revision:string;provider:string}[]};
  const revision=list.configurations[0].revision;
  const settings=await (await call({version:1,operation:'read'})).json() as {settings:{revision:number;forgetGeneration:number}};
  const change={kind:'edit',expectedRevision:settings.settings.revision,expectedGeneration:settings.settings.forgetGeneration,sharing:{provider:'openai',configurationRevision:revision,merchantSummary:true,transactionDetails:true}};
  const proof=await (await call({version:1,operation:'preview',change})).json() as {proof:unknown};
  expect((await call({version:1,operation:'edit',change,proof:proof.proof,consent:true})).status).toBe(200);
});
afterEach(()=>{fixture.close();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('Pulse tools happy',()=>{
  it('previews one public search and returns only a cited result',async()=>{
    const {approval,disclosure}=await approve(search);
    expect(disclosure).toMatchObject({...search,endpoint:'https://api.openai.com/v1/responses',model:config.model,
      maxToolCalls:1,mayCharge:true,accountAccess:'unverified'});
    expect(outgoing).not.toHaveBeenCalled();
    const response=await call(approval);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({result:{tool:'web_search',text:'Metro history',citations:[{url,title:'History'}]}});
    expect(outgoing).toHaveBeenCalledOnce();
    const [endpoint,init]=outgoing.mock.calls[0];
    expect(endpoint).toBe(disclosure.endpoint);
    expect(init?.redirect).toBe('manual');
    expect(JSON.parse(String(init?.body))).toMatchObject({model:config.model,store:false,max_tool_calls:1,tools:[{type:'web_search'}],
      input:disclosure.prompt,include:['web_search_call.action.sources'],max_output_tokens:disclosure.maxOutputTokens});
    expect(init?.body).not.toMatch(/synthetic-key|personal|owner|transactions|2026-10|receipt|amount|image_generation/);
    expect((await call(approval)).status).toBe(409);
    expect(outgoing).toHaveBeenCalledOnce();
  });
});

describe('Pulse tools failure',()=>{
  it('blocks an unknown model locally before sharing',async()=>{
    await call({...config,model:'gpt-6-luna-unknown'},'/configuration');
    expect(await (await preview(icon)).json()).toMatchObject({source:'local',code:'unverified_model'});
    expect(outgoing).not.toHaveBeenCalled();
  });
});


function chunk(type:string,bytes:Buffer) {
  const chunk=Buffer.alloc(bytes.length+12);
  chunk.writeUInt32BE(bytes.length);
  chunk.write(type,4);
  bytes.copy(chunk,8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
  return chunk;
}
function draft() {
  const header=Buffer.from('00000400000004000806000000','hex');
  const pixels=Buffer.alloc(1024*4097);
  pixels.fill(255,4097*512+1025,4097*512+3073);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

describe('Pulse tools happy',()=>{
  it('gives image generation a reasoning token budget while other tools stay at 1024',async()=>{
    const {disclosure}=await approve(icon);
    expect(disclosure.maxOutputTokens).toBeGreaterThanOrEqual(4096);
    const {disclosure:searchDisclosure}=await approve(search);
    expect(searchDisclosure.maxOutputTokens).toBe(1024);
  });
  it('sends the image budget as max_output_tokens',async()=>{
    const {approval}=await approve(icon);
    const image=draft();
    outgoing.mockResolvedValueOnce(Response.json(reply({type:'image_generation_call',status:'completed',result:image})));
    expect((await call(approval)).status).toBe(200);
    const body=JSON.parse(String(outgoing.mock.calls[0][1]?.body));
    expect(body.max_output_tokens).toBeGreaterThanOrEqual(4096);
  });
  it('charges one bounded image operation and isolates receipt consent',async()=>{
    const {approval,disclosure}=await approve(icon);
    expect(disclosure).toMatchObject({tool:'image_generation',maxToolCalls:1,mayCharge:true,
      capabilities:{imageInput:true,directImageOutput:false,image_generation:true,web_search:true,text:true,structuredResults:true}});
    expect((await call(approval,'/ocr/scan')).status).toBe(400);
    expect(outgoing).not.toHaveBeenCalled();
    const image=draft();
    outgoing.mockResolvedValueOnce(Response.json(reply({type:'image_generation_call',status:'completed',result:image})));
    const results=await Promise.all([call(approval),call(approval)]);
    expect(results.map(response=>response.status).sort()).toEqual([200,409]);
    expect(await results.find(r=>r.ok)!.json()).toMatchObject({result:{tool:'image_generation',accountAccess:'verified',
      draft:image,format:'png',configurationRevision:disclosure.configurationRevision}});
    expect(outgoing).toHaveBeenCalledOnce();
    const body=JSON.parse(String(outgoing.mock.calls[0][1]?.body));
    expect(body).toMatchObject({input:disclosure.prompt,max_tool_calls:1,tool_choice:'required',tools:[
      {type:'image_generation',model:'gpt-image-2.5-flare',size:'1024x1024',background:'transparent',quality:'low',action:'generate',output_format:'png'}]});
    expect(JSON.stringify(body)).not.toMatch(/Metro|owner|personal|web_search|transactions|receipt/);
    expect(await fixture.db.prepare('SELECT purpose,consumed_at FROM pulse_permissions').first()).toMatchObject({purpose:'image_generation',consumed_at:expect.any(Number)});
  });
  it.each([
    ['openai',config.endpoint,{choices:[{message:{content:'ok'}}]}],
    ['deepseek','https://api.deepseek.com/chat/completions',{choices:[{message:{content:'ok'}}]}],
    ['anthropic','https://api.anthropic.com/v1/messages',{content:[{type:'text',text:'ok'}]}],
  ] as const)('retains ordinary %s text without tool approval',async(provider,endpoint,payload)=>{
    await call({...config,provider,endpoint,model:'ordinary-text'},'/configuration');
    const list2=await (await call({},'')).json() as {configurations:{revision:string;provider:string}[]};
    const rev=list2.configurations.find(item=>item.provider===provider)!.revision;
    const cur=await (await call({version:1,operation:'read'})).json() as {settings:{revision:number;forgetGeneration:number}};
    const ch={kind:'edit',expectedRevision:cur.settings.revision,expectedGeneration:cur.settings.forgetGeneration,sharing:{provider,configurationRevision:rev,merchantSummary:true,transactionDetails:true}};
    const pr=await (await call({version:1,operation:'preview',change:ch})).json() as {proof:unknown};
    expect((await call({version:1,operation:'edit',change:ch,proof:pr.proof,consent:true})).status).toBe(200);
    const {approval}=await approve({kind:'text',provider,from:'2026-10-01',to:'2026-10-31'});
    outgoing.mockResolvedValueOnce(Response.json(payload));
    expect(await (await call(approval)).json()).toMatchObject({analysis:'ok'});
    expect(outgoing.mock.calls[0][0]).toBe(endpoint);
    expect(outgoing.mock.calls[0][1]?.body).not.toMatch(/tools|image_generation|web_search/);
    expect(outgoing).toHaveBeenCalledOnce();
  });
});

describe('Pulse tools failure',()=>{
  it('rejects unsupported models unknown gateways and missing credentials',async()=>{
    await call({...config,model:'text-embedding-3-small'},'/configuration');
    expect(await (await preview(icon)).json()).toMatchObject({source:'local',code:'unsupported_model'});
    await fixture.db.prepare("UPDATE ai_credentials SET endpoint='https://other.example/v1/chat/completions'").run();
    expect(await (await preview(icon)).json()).toMatchObject({source:'local',code:'unapproved_endpoint'});
    await fixture.db.prepare('DELETE FROM ai_credentials').run();
    expect(await (await preview(icon)).json()).toMatchObject({source:'local',code:'not_configured'});
    expect(outgoing).not.toHaveBeenCalled();
  });
  it.each([
    ['credential replacement',"UPDATE ai_credentials SET revision='replacement'"],
    ['access withdrawal','UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP'],
    ['permission withdrawal','DELETE FROM pulse_permissions'],
    ['Forget',`INSERT INTO pulse_settings(ledger_id,user_id,forget_generation) VALUES(NEW.ledger_id,NEW.user_id,1)
      ON CONFLICT(ledger_id,user_id) DO UPDATE SET forget_generation=forget_generation+1`],
  ])('does not dispatch after %s while consuming approval',async(_name,query)=>{
    const {approval}=await approve(search);
    await fixture.db.prepare(`CREATE TEMP TRIGGER during_claim AFTER INSERT ON pulse_permissions BEGIN ${query}; END`).run();
    const response=await call(approval);
    expect(response.status).toBe(409);
    expect(outgoing).not.toHaveBeenCalled();
  });
  it('does not replay after a credential reset with no saved settings',async()=>{
    const {approval}=await approve(search);
    expect((await call(approval)).status).toBe(200);
    await fixture.db.prepare('UPDATE ai_credentials SET model=model').run();
    expect([400,409]).toContain((await call(approval)).status);
    expect(outgoing).toHaveBeenCalledOnce();
    const list3=await (await call({},'')).json() as {configurations:{revision:string}[]};
    const rev3=list3.configurations[0].revision;
    const cur3=await (await call({version:1,operation:'read'})).json() as {settings:{revision:number;forgetGeneration:number}};
    const ch3={kind:'edit',expectedRevision:cur3.settings.revision,expectedGeneration:cur3.settings.forgetGeneration,sharing:{provider:'openai',configurationRevision:rev3,merchantSummary:true,transactionDetails:true}};
    const pr3=await (await call({version:1,operation:'preview',change:ch3})).json() as {proof:unknown};
    expect((await call({version:1,operation:'edit',change:ch3,proof:pr3.proof,consent:true})).status).toBe(200);
    expect((await call((await approve(search)).approval)).status).toBe(200);
    expect(outgoing).toHaveBeenCalledTimes(2);
  });
  it('rejects widened scope swapped owners and stale approval',async()=>{
    const {approval}=await approve(icon);
    for(const change of [{...icon,amount:10},{...icon,concept:'CAD 12.50'},{...search,topic:'receipt'},{...search,region:'34 Main Street'},
      {...search,name:'Metro\nBuy now'},{...icon,concept:'a'.repeat(81)},{...icon,provider:'anthropic'},{...search,maxToolCalls:2}]){
      expect((await preview(change)).ok).toBe(false);
    }
    for(const change of [search,{...icon,concept:'bus'}]) expect((await call({...approval,change})).status).toBe(409);
    expect((await call({...approval,consent:false})).status).toBe(400);
    expect((await call(approval,'/pulse','second')).ok).toBe(false);
    await call({...config,credential:'new-key'},'/configuration');
    expect((await call(approval)).status).toBe(409);
    expect(outgoing).not.toHaveBeenCalled();
  });
  it.each([
    ['key replacement',"UPDATE ai_credentials SET revision='new-revision'"],
    ['access revocation',"UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP"],
    ['permission withdrawal','DELETE FROM pulse_permissions'],
  ])('discards stale provider output after %s',async(_name,query)=>{
    const {approval}=await approve(search);
    outgoing.mockImplementationOnce(async()=>{
      await fixture.db.prepare(query).run();
      return Response.json(reply(lookup,message));
    });
    const response=await call(approval);
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain('Metro history');
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it.each([
    [401,'invalid_api_key','credentials'],[403,'permission_denied','access_denied'],
    [429,'insufficient_quota','quota'],[429,'rate_limit_exceeded','rate_limit'],[503,'server_error','unavailable'],
    [400,'unsupported_tool','unsupported_tool'],
  ] as const)('reports provider failure %i %s without retry',async(status,providerCode,code)=>{
    const {approval}=await approve(search);
    const headers={'x-request-id':'req_abc123def456','retry-after':'15'};
    outgoing.mockResolvedValueOnce(Response.json({error:{code:providerCode,message:'Web search is disabled for this organization.'}},{status,headers}));
    const response=await call(approval);
    expect(response.ok).toBe(false);
    expect(await response.json()).toMatchObject({code,source:'provider',providerCode,requestId:'req_abc123def456',
      reason:'Web search is disabled for this organization.',retryAfterSeconds:15});
    expect((await call(approval)).status).toBe(409);
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it('maps image moderation to refused with 422 and logs a sanitized failure line',async()=>{
    const {approval}=await approve(icon);
    outgoing.mockResolvedValueOnce(Response.json({error:{code:'moderation_blocked',message:'Your request was rejected by our safety system. synthetic-key private prompt'}},{status:400}));
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
    const response=await call(approval);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({code:'refused',source:'provider',providerCode:'moderation_blocked',reason:null});
    expect(warn).toHaveBeenCalledWith('pulse_tool_failure','refused','moderation_blocked','-','no_reason');
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/synthetic-key|private prompt/);
  });
  it('removes unsafe provider details and echoed secrets',async()=>{
    const {approval}=await approve(search);
    const error={code:'synthetic-key',message:'Authorization: Bearer synthetic-key account123. Metro paid CAD 50.'};
    outgoing.mockResolvedValueOnce(Response.json({error},{status:403,headers:{'x-request-id':'req_synthetic-key'}}));
    const response=await call(approval);
    const body=await response.json();
    expect(body).toMatchObject({code:'access_denied',source:'provider',reason:null});
    expect(JSON.stringify(body)).not.toMatch(/synthetic|Bearer|Metro|account123|CAD/);
  });
  it.each([
    ['incomplete',{...reply(lookup,message),status:'incomplete'},'incomplete'],
    ['wrong model',{...reply(lookup,message),model:'different'},'invalid_result'],
    ['refusal',reply({...message,content:[{type:'refusal',refusal:'private'}]}),'refused'],
    ['generic function',reply({type:'function_call'},message),'invalid_result'],
    ['multiple searches',reply(lookup,lookup,message),'invalid_result'],
    ['missing search',reply(message),'invalid_result'],
    ['partial message',reply(lookup,{...message,status:'incomplete'}),'invalid_result'],
    ['uncited claim',reply(lookup,{...message,content:[{...message.content[0],annotations:[]}]}),'invalid_result'],
    ['invented URL',reply(lookup,{...message,content:[{...message.content[0],annotations:[{...citation,url:'https://www.other.ca/'}]}]}),'invalid_result'],
    ['credential echo',reply(lookup,{...message,content:[{...message.content[0],text:'synthetic%2Dkey'}]}),'invalid_result'],
    ['truncated image',reply({type:'image_generation_call',result:'iVBORw0KGgo=',status:'completed'}),'invalid_result'],
    ['undeclared link',reply(lookup,{...message,content:[{...message.content[0],text:'Metro [history](https://www.metro.ca/about)'}]}),'invalid_result'],
  ] as const)('rejects %s',async(name,payload,code)=>{
    const {approval}=await approve(name==='truncated image'?icon:search);
    outgoing.mockResolvedValueOnce(Response.json(payload));
    const response=await call(approval);
    expect(response.ok).toBe(false);
    expect(await response.json()).toMatchObject({code});
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it('never retries an ambiguous disconnect',async()=>{
    const {approval}=await approve(search);
    outgoing.mockRejectedValueOnce(new Error('private transport details'));
    const response=await call(approval);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({code:'unknown_completion',source:'local'});
    expect((await call(approval)).status).toBe(409);
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it('stops outstanding work without claiming refunds or blocking new previews',async()=>{
    const deployment=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
    expect(deployment.compatibility_flags).toContain('enable_request_signal');
    const controller=new AbortController();
    const {approval}=await approve(search);
    outgoing.mockImplementationOnce(async(_endpoint,init)=>{
      controller.abort();
      expect(init?.signal?.aborted).toBe(true);
      return Response.json(reply(lookup,message));
    });
    const response=await call(approval,'/pulse','owner',controller.signal);
    expect(response.ok).toBe(false);
    expect(await response.json()).toMatchObject({code:'stopped',source:'local',mayHaveBeenCharged:true});
    expect((await call(approval)).status).toBe(409);
    const next=await approve(search);
    expect((await call(next.approval)).ok).toBe(true);
    expect(outgoing).toHaveBeenCalledTimes(2);
  });
});

describe('Pulse tools failure',()=>{
  it('rejects a corrupt PNG with valid signatures and dimensions',async()=>{
    const broken=Buffer.from(draft(),'base64');
    broken[45]^=0xff;
    outgoing.mockResolvedValueOnce(Response.json(reply({type:'image_generation_call',status:'completed',result:broken.toString('base64')})));
    const {approval}=await approve(icon);
    expect(await (await call(approval)).json()).toMatchObject({code:'invalid_result'});
  });
  it('drops provider errors after switching credentials',async()=>{
    const {approval}=await approve(search);
    outgoing.mockImplementationOnce(async()=>{
      await call({...config,credential:'new-key'},'/configuration');
      return Response.json({error:{code:'permission_denied',message:'Permission denied.'}},{status:403});
    });
    expect((await call(approval)).status).toBe(409);
  });
  it.each([
    ['non HTTPS','http://www.metro.ca/'],['local IP','https://127.0.0.1/admin'],
    ['secret query','https://www.metro.ca/about?key=abc'],['unsafe protocol','javascript:alert(1)'],
  ])('rejects a matching unsafe source with %s',async(_case,href)=>{
    const {approval}=await approve(search);
    const callItem={...lookup,action:{type:'search',sources:[{...source,url:href}]}};
    const content={...message.content[0],annotations:[{...citation,url:href}]};
    outgoing.mockResolvedValueOnce(Response.json(reply(callItem,{...message,content:[content]})));
    expect(await (await call(approval)).json()).toMatchObject({code:'invalid_result'});
  });
  it('discards oversized responses without automatic retry',async()=>{
    const {approval}=await approve(search);
    outgoing.mockResolvedValueOnce(Response.json({...reply(lookup,message),padding:'a'.repeat(262144)}));
    expect(await (await call(approval)).json()).toMatchObject({code:'invalid_result'});
    expect((await call(approval)).status).toBe(409);
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it('fails closed at the deadline even if transport ignores abort',async()=>{
    const {approval,disclosure}=await approve(search);
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    let begin!:()=>void; const started=new Promise<void>(resolve=>{begin=resolve;});
    let finish!:(result:Response)=>void; const pending=new Promise<Response>(resolve=>{finish=resolve;});
    outgoing.mockImplementationOnce(async()=>{begin();return pending;});
    try {
      const request=call(approval);
      await started;
      await vi.advanceTimersByTimeAsync(disclosure.deadlineMs);
      const result=await Promise.race([request,new Promise<null>(resolve=>setImmediate(()=>resolve(null)))]);
      finish(Response.json(reply(lookup,message)));
      expect(result?.status).toBe(503);
      expect(await result?.json()).toMatchObject({code:'timeout',mayHaveBeenCharged:true});
      expect((await call(approval)).status).toBe(409);
      expect(outgoing).toHaveBeenCalledOnce();
    } finally {vi.useRealTimers();}
  });
});

describe('Pulse tools failure',()=>{
  it('rejects invalid compressed data even with a correct checksum',async()=>{
    const bytes=Buffer.from(draft(),'base64');
    const result=Buffer.concat([bytes.subarray(0,33),chunk('IDAT',Buffer.from('invalid')),bytes.subarray(-12)]).toString('base64');
    outgoing.mockResolvedValueOnce(Response.json(reply({type:'image_generation_call',status:'completed',result})));
    const {approval}=await approve(icon);
    expect((await call(approval)).status).toBe(422);
  });
  it('rejects a credential embedded in provider metadata',async()=>{
    const bytes=Buffer.from(draft(),'base64');
    const result=Buffer.concat([bytes.subarray(0,33),chunk('tEXt',Buffer.from(config.credential)),bytes.subarray(33)]).toString('base64');
    outgoing.mockResolvedValueOnce(Response.json(reply({type:'image_generation_call',status:'completed',result})));
    const {approval}=await approve(icon);
    const response=await call(approval);
    if(response.ok) expect((await response.json()).result.draft).toBe(draft());
    else expect(response.status).toBe(422);
  });
});

describe('Pulse tools failure',()=>{
  it.each(['[read](javascript:alert(1))','See https://evil.invalid/link?token=private','data:image/svg+xml,abc'])(
    'blocks links outside the verified citations %#',async text=>{
      const {approval}=await approve(search);
      outgoing.mockResolvedValueOnce(Response.json(reply(lookup,{...message,content:[{...message.content[0],text}]})));
      const response=await call(approval);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({code:'invalid_result'});
    });
  it('binds pricing options to the reviewed operation',async()=>{
    const {disclosure}=await approve(icon);
    expect(disclosure).toMatchObject({options:{type:'image_generation',quality:'low',size:'1024x1024',model:'gpt-image-2.5-flare'}});
    expect((await preview({...search,options:{search_context_size:'high'}})).status).toBe(400);
    expect(outgoing).not.toHaveBeenCalled();
  });
});

describe('Pulse tools failure',()=>{
  it('localizes tool errors and invalid input in each supported language',async()=>{
    const codes=['unapproved_endpoint','unsupported_model','unverified_model','not_configured','credentials','access_denied',
      'unsupported_tool','quota','rate_limit','unavailable','refused','incomplete','invalid_result','unknown_completion','stopped','timeout'] as const;
    const invalid=await (await preview({...search,region:'10 Main Street'})).json();
    const errors=[invalid.message,...codes.map(code=>new ToolFailure(code).body.message)];
    for(const locale of localeTags.filter(locale=>locale!=='en')){
      const t=translatorFor('native',locale);
      for(const error of errors) expect(systemMessage(t,error)).not.toBe(error);
    }
  });
});
