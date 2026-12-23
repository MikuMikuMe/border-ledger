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
function setup(officialUrl?:string){
  const send=vi.fn(async(body:PulseRequest)=>officialUrl?replyNaming(body,officialUrl):reply(body));
  const session=new PublicShopSession(send,vi.fn(),owner);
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
