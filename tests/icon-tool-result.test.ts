import {describe,expect,it} from 'vitest';
import {readToolResult} from '../worker/pulse-tool-result';
import type {PulseToolDisclosure} from '../shared/pulse-tools';


const plan:PulseToolDisclosure={
  kind:'tool',provider:'openai',tool:'icon_suggestion',concept:'Hobbies & Collectibles',
  target:{categoryId:'hobbies',revision:0},
  endpoint:'https://api.openai.com/v1/responses',model:'gpt-6-luna',configurationRevision:'rev-1',
  prompt:'Choose one icon key.',maxToolCalls:1,maxOutputTokens:1024,mayCharge:true,accountAccess:'unverified',
  capabilities:{text:true,imageInput:true,directImageOutput:false,image_generation:true,web_search:true,structuredResults:true},
  deadlineMs:30000,options:{type:'icon_suggestion'}};
const credential='synthetic-key';
const message=(text:string)=>({type:'message',role:'assistant',status:'completed',
  content:[{type:'output_text',text,annotations:[]}]});
const reply=(...output:unknown[])=>Response.json({object:'response',model:'gpt-6-luna',status:'completed',output});
const suggest=(...output:unknown[])=>readToolResult(reply(...output),plan,credential);
const json=(key:string,reason:string)=>JSON.stringify({key,reason});

describe('icon suggestion parsing',()=>{
  it('accepts the exact JSON reply it asks for',async()=>{
    await expect(suggest(message(json('book','Books fit hobbies and collecting.'))))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:'Books fit hobbies and collecting.'});
  });
  it('accepts a reasoning item before the message and a fenced reply',async()=>{
    const text='```json\n'+json('book','Books fit hobbies & collecting.')+'\n```';
    await expect(suggest({type:'reasoning',status:'completed',summary:[]},message(text)))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:'Books fit hobbies & collecting.'});
  });
  it('accepts JSON wrapped in a sentence of prose',async()=>{
    const text='Here is a good fit: '+json('ticket','Tickets stand for shows and events.')+' I hope that helps!';
    await expect(suggest(message(text)))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'ticket',reason:'Tickets stand for shows and events.'});
  });
  it('accepts ordinary punctuation and digits in the reason',async()=>{
    const reason="Hobbies & collectibles: books, games, tickets + learning (24/7 fun) — it's the best!";
    await expect(suggest(message(json('book',reason))))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason});
  });
  it('truncates an over-long reason instead of discarding the suggestion',async()=>{
    const reason=('A book fits hobbies and collectibles because reading and keeping stories '
      +'sparks curiosity and joy every day at home. ').repeat(2).trim();
    expect(reason.length).toBeGreaterThan(120);
    await expect(suggest(message(json('book',reason))))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:reason.slice(0,120)});
  });
  it('accepts a reply text longer than 512 characters',async()=>{
    const reason=('Books and games invite collecting, reading, playing, and sharing stories '
      +'with curious friends at home. ').repeat(6).trim();
    const text=json('book',reason);
    expect(text.length).toBeGreaterThan(512);
    await expect(suggest(message(text)))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:reason.slice(0,120)});
  });
  it('accepts harmless extra fields beside key and reason',async()=>{
    const text=JSON.stringify({key:'music',reason:'Music fits listening and playing.',confidence:0.9});
    await expect(suggest(message(text)))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'music',reason:'Music fits listening and playing.'});
  });
  it('joins a reply split across output text parts',async()=>{
    const split={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:'{"key":"camera","reason":"Cameras capture ',annotations:[]},
      {type:'output_text',text:'collections and trips."}',annotations:[]}]};
    await expect(suggest(split))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'camera',reason:'Cameras capture collections and trips.'});
  });
  it('accepts accented letters with an ordinary apostrophe',async()=>{
    const reason="Les cafés, les livres et l'été créent un passe-temps joyeux!";
    await expect(suggest(message(json('book',reason))))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason});
  });
  it.each([
    ['angle-bracket HTML in the reason',json('book','Books fit <b>hobbies</b>.')],
    ['an embedded script tag in the reason',json('book','Books fit <script>alert(1)</script> hobbies.')],
    ['a newline inside the reason',json('book','Books fit\nhobbies.')],
    ['a control character inside the reason',json('book','Books fit\u0007 hobbies.')],
    ['a reason with no letter at all',json('book','!!! ??? ...')],
    ['an unknown icon key',json('nosuchicon','Books fit hobbies.')],
    ['plain prose with no JSON object', 'A book icon would fit hobbies well.'],
    ['a credential echoed in the reason',json('book','Books fit synthetic-key hobbies.')],
    ['a credential echoed as the key',json(credential,'Books fit hobbies.')],
  ])('rejects %s as invalid_result',async(_name,text)=>{
    await expect(suggest(message(text))).rejects.toMatchObject({code:'invalid_result',body:{code:'invalid_result',mayHaveBeenCharged:true}});
  });
  it('reports a refusal-only reply as refused, not invalid_result',async()=>{
    const refused={type:'message',role:'assistant',status:'completed',content:[{type:'refusal',refusal:'I cannot help.'}]};
    await expect(suggest(refused)).rejects.toMatchObject({code:'refused',body:{code:'refused',mayHaveBeenCharged:true}});
  });
  it('rejects a reply holding two JSON objects instead of guessing one',async()=>{
    const text=json('book','Books fit hobbies.')+' '+json('house','A second object follows.');
    await expect(suggest(message(text))).rejects.toMatchObject({code:'invalid_result'});
  });
  it('uses a usable text part when a refusal part is also listed',async()=>{
    const mixed={type:'message',role:'assistant',status:'completed',content:[
      {type:'refusal',refusal:'no'},
      {type:'output_text',text:json('gift','Gifts fit giving and receiving.'),annotations:[]}]};
    await expect(suggest(mixed))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'gift',reason:'Gifts fit giving and receiving.'});
  });
});

describe('web search with split output text',()=>{
  const url='https://www.metro.ca/about';
  const searchPlan:PulseToolDisclosure={...plan,tool:'web_search',name:'Metro',region:'Toronto',topic:'history',
    prompt:'Search Metro history.',deadlineMs:30000,options:{type:'web_search',search_context_size:'low'}};
  const lookup={type:'web_search_call',status:'completed',
    action:{type:'search',sources:[{type:'url',url}]}};
  const annotation={type:'url_citation',start_index:0,end_index:5,url,title:'History'};
  it('returns the joined text with its citation and does not crash',async()=>{
    const split={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:'Met',annotations:[annotation]},
      {type:'output_text',text:'ro history',annotations:[]}]};
    const result=await readToolResult(reply(lookup,split),searchPlan,credential);
    expect(result).toMatchObject({tool:'web_search',text:'Metro history'});
  });
});
