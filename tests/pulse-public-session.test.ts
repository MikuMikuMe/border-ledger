import {afterEach,expect,it,vi} from 'vitest';
import {PublicShopSession} from '../shared/public-shop-session';
import {publicPrompt} from '../shared/public-shop';
import type {PulseBridgeResponse,PulseRequest} from '../shared/pulse-operations';

const shop={name:'Page One',region:'Canada',topic:'history'} as const;
const owner={userId:'owner',ledgerId:'personal'};
const origin='https://pageone.example.org/about';
const base={model:'gpt-6-luna',configurationRevision:'abc'};
function reply(body:PulseRequest):PulseBridgeResponse{
  if(body.operation==='preview'){
    if(body.change.kind!=='tool'||body.change.tool!=='web_search')throw Error('Wrong tool');
    if(!body.change.purpose)throw Error('Missing purpose');
    const proof={nonce:'a'.repeat(36),previewHash:'b'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+60};
    return {version:1,operation:'preview',...owner,proof,disclosure:{...body.change,...base,endpoint:'https://api.openai.com/v1/responses',maxToolCalls:1,
      maxOutputTokens:1024,mayCharge:true,accountAccess:'unverified',deadlineMs:30000,prompt:publicPrompt(body.change),
      options:{type:'web_search',search_context_size:'low'},
      capabilities:{web_search:true,image_generation:true,imageInput:true,text:true,directImageOutput:false,structuredResults:true}}};
  }
  return {version:1,operation:'confirm',result:{tool:'web_search',...base,accountAccess:'verified',evidence:{...shop,founded:1976,url:origin,checkedAt:Date.now()}}};
}
function replyNaming(body:PulseRequest,officialUrl:string){
  const answer=reply(body);
  if(body.operation!=='preview')return answer;
  if('disclosure' in answer)Object.assign(answer.disclosure,{officialUrl,prompt:publicPrompt(body.change as never,officialUrl)});
  return answer;
}
function consentStore(allowed:boolean,answer=true,fail=false){
  const store={saved:0,
    async allowed(){if(fail)throw new Error('offline');return allowed;},
    async save(){if(fail)throw new Error('offline');store.saved++;allowed=true;return {userId:'owner',ledgerId:'personal',revision:2,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[{provider:'openai',configurationRevision:'abc',merchantSummary:true,transactionDetails:true}],memory:[]} as never;}};
  let prompts=0;
  const settings={userId:'owner',ledgerId:'personal',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:allowed?[{provider:'openai',configurationRevision:'abc',merchantSummary:true,transactionDetails:true}]:[],memory:[]};
  const consent={store:store as never,read:async()=>{if(fail)throw new Error('offline');return {...settings,sharing:allowed?settings.sharing:[]} as never;},revision:async()=>'abc',prompt:async()=>{prompts++;return answer;},labels:{title:'Allow AI?',message:'OpenAI will receive what you choose to use here.',allow:'Allow',cancel:'Cancel'}};
  return {consent,store,get prompts(){return prompts;}};
}
function setup(officialUrl?:string,consent?:Parameters<PublicShopSession['setConsent']>[0]){
  const send=vi.fn(async(body:PulseRequest)=>officialUrl?replyNaming(body,officialUrl):reply(body));
  const session=new PublicShopSession(send,vi.fn(),owner);
  if(consent)session.setConsent(consent);
  session.edit(shop);
  return {send,session};
}
afterEach(()=>{vi.useRealTimers();});

it('retires an expired preview without a paid confirmation or stale button',async()=>{
  vi.useFakeTimers();
  const {session,send}=setup();
  await session.submit();
  expect(session.review).toBeDefined();
  vi.advanceTimersByTime(60000);
  expect(session.review).toBeUndefined();
  expect(session.status).toBe('changed');
  expect(send).toHaveBeenCalledOnce();
});
it('distinguishes cancelled local preview and stopped provider calls and ignores late replies',async()=>{
  const {session,send}=setup();
  const pending=session.submit();
  session.stop();
  await pending;
  expect(session.status).toBeUndefined();
  expect(session.review).toBeUndefined();
  await session.submit();
  const sent=session.submit();
  const duplicate=session.submit();
  session.stop();
  await Promise.all([sent,duplicate]);
  expect(session.status).toBe('stopped');
  session.stop();
  expect(session.status).toBe('stopped');
  expect(session.result).toBeUndefined();
  expect(send).toHaveBeenCalledTimes(3);
});
it('preserves the charge warning when an edit interrupts a paid request',async()=>{
  const {session}=setup();
  await session.submit();
  const paid=session.submit();
  session.edit({name:'Second shop'});
  await paid;
  expect(session.status).toBe('stopped');
  expect(session.result).toBeUndefined();
  expect(session.input.name).toBe('Second shop');
});
it('checks active owner, destination and purpose before approval',async()=>{
  const {session,send}=setup();
  const valid=reply({version:1,operation:'preview',change:{...shop,purpose:'learn',kind:'tool',provider:'openai',tool:'web_search'}});
  if(!('disclosure' in valid))throw Error();
  for(const patch of [{userId:'second'},{ledgerId:'second'},{disclosure:{...valid.disclosure,prompt:'Private history'}},
    {disclosure:{...valid.disclosure,endpoint:'https://other.example.org/'}}]){
    send.mockResolvedValueOnce({...valid,...patch} as PulseBridgeResponse);
    await session.submit();
    expect(session.review).toBeUndefined();
  }
  expect(send.mock.calls.every(([request])=>request.operation==='preview')).toBe(true);
});
it('requires a current local authorization before reading the cache',async()=>{
  const {session,send}=setup();
  await session.submit();
  await session.submit();
  expect(session.result?.url).toBe(origin);
  session.stop();
  send.mockImplementationOnce(async body=>{
    const data=reply(body);
    if('proof' in data)data.proof.expiresAt=Math.floor(Date.now()/1000)-60;
    return data;
  });
  await session.submit();
  expect(session.result).toBeUndefined();
  expect(session.status).toBe('changed');
  session.dispose();
});
it('rejects stale configuration and clears results after a change',async()=>{
  const {session,send}=setup();
  await session.submit();
  await session.submit();
  expect(session.result?.url).toBe(origin);
  session.edit({name:'Page Two'});
  expect(session.result).toBeUndefined();
  session.edit({name:'Page One'});
  send.mockImplementationOnce(async body=>{
    const data=reply(body);
    if('disclosure' in data)Object.assign(data.disclosure,{configurationRevision:'new'});
    return data;
  });
  await session.submit();
  expect(session.result).toBeUndefined();
  expect(session.review).toBeDefined();
  await session.submit();
  expect(session.result).toBeUndefined();
  session.dispose();
});
it('accepts a preview whose text names the shop’s own page',async()=>{
  const {session}=setup(origin);
  await session.submit();
  expect(session.review?.plan).toMatchObject({officialUrl:origin,prompt:expect.stringContaining(origin)});
});

it('asks once before the first public shop search and then searches without asking',async()=>{
  const {consent,store}=consentStore(false);
  const {session,send}=setup(undefined,consent);
  await session.submit();
  expect(session.review).toBeDefined();
  expect(store.saved).toBeGreaterThanOrEqual(1);
  await session.submit();
  expect(session.result?.url).toBe(origin);
  expect(send.mock.calls.map(([body])=>body.operation)).toEqual(['preview','confirm']);
});
it('sends no public shop search when the person says no',async()=>{
  const {consent}=consentStore(false,false);
  const {session,send}=setup(undefined,consent);
  await session.submit();await session.submit();
  expect(send.mock.calls.filter(([body])=>body.operation==='confirm')).toHaveLength(0);
  expect(send).not.toHaveBeenCalled();
  expect(session.review).toBeUndefined();
  expect(session.result).toBeUndefined();
});
it('asks before the first preview when no yes is saved, and does not ask after a yes',async()=>{
  const events:string[]=[];
  const {consent}=consentStore(false);
  const {session,send}=setup(undefined,{...consent,prompt:async()=>{events.push('question');return true;}});
  send.mockImplementation(async body=>{events.push(body.operation);return reply(body);});
  await session.submit();await session.submit();
  expect(events).toEqual(['question','preview','confirm']);
  expect(session.result?.url).toBe(origin);
});
it('searches without asking when AI is already allowed',async()=>{
  const {consent}=consentStore(true);
  const {session,send}=setup(undefined,consent);
  await session.submit();await session.submit();
  expect(session.result?.url).toBe(origin);
  expect(send.mock.calls.filter(([body])=>body.operation==='confirm')).toHaveLength(1);
});
it('shows a message and sends nothing when saving the yes fails',async()=>{
  const {consent}=consentStore(false,true,true);
  const {session,send}=setup(undefined,consent);
  await session.submit();await session.submit();
  expect(send.mock.calls.filter(([body])=>body.operation==='confirm')).toHaveLength(0);
  expect(send).not.toHaveBeenCalled();
  expect(session.status).toBe('unavailable');
});
