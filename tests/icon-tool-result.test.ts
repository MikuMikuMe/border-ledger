import {describe,expect,it,vi} from 'vitest';
import {readToolResult} from '../worker/pulse-tool-result';
import {sourcedResult} from '../worker/public-shop';
import {drawing} from './helpers/icon-drawing';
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
  it('accepts a control character that only appears past the 120-char cut',async()=>{
    const reason='A book fits hobbies. '.repeat(8).trim()+'\nhobbies.';
    expect(reason.length).toBeGreaterThan(120);
    expect(reason.slice(0,120)).not.toMatch(/\n/);
    await expect(suggest(message(json('book',reason))))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:reason.slice(0,120)});
  });
  it('rejects an embedded script tag inside the kept 120 characters',async()=>{
    const reason='A book fits hobbies. <script>alert(1)</script> '.repeat(2);
    expect(reason.indexOf('<script>')).toBeLessThan(120);
    await expect(suggest(message(json('book',reason)))).rejects.toMatchObject({code:'invalid_result'});
  });
  it('truncates a long plain reason over the cut without discarding the suggestion',async()=>{
    const reason='A book fits hobbies. '.repeat(8).trim()+' hobbies.';
    expect(reason.length).toBeGreaterThan(120);
    await expect(suggest(message(json('book',reason))))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:reason.slice(0,120)});
  });
  it('accepts a reason ending in a tab past the cut but not before it',async()=>{
    const long='A book fits '.repeat(20).trimEnd();
    const reason=long+'\t and hobbies.';
    await expect(suggest(message(json('book',reason))))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:reason.slice(0,120).trim()});
  });
  it('rejects a lone surrogate inside the kept reason',async()=>{
    const reason='Books fit \uD800 hobbies.';
    await expect(suggest(message(json('book',reason)))).rejects.toMatchObject({code:'invalid_result'});
  });
  it('rejects a lone low surrogate inside the kept reason',async()=>{
    const reason='Books fit \uDC00 hobbies.';
    await expect(suggest(message(json('book',reason)))).rejects.toMatchObject({code:'invalid_result'});
  });
  it('accepts JSON surrounded by prose that itself contains braces',async()=>{
    const text='Here {note} is the pick: '+json('ticket','Tickets stand for shows and events.')+' {see below}';
    await expect(suggest(message(text)))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'ticket',reason:'Tickets stand for shows and events.'});
  });
  it('accepts braces inside a preceding string literal before the JSON',async()=>{
    const text='Note "use {this} one" then '+json('book','Books fit hobbies and collecting.');
    await expect(suggest(message(text)))
      .resolves.toMatchObject({tool:'icon_suggestion',key:'book',reason:'Books fit hobbies and collecting.'});
  });
  it('rejects two complete suggestion objects without picking one',async()=>{
    const text=json('book','Books fit hobbies.')+' '+json('ticket','Also a good fit.');
    await expect(suggest(message(text))).rejects.toMatchObject({code:'invalid_result'});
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

describe('image generation reply parsing',()=>{
  const imagePlan:PulseToolDisclosure={...plan,tool:'image_generation',concept:'pump bottle',target:{categoryId:'rent',revision:0},
    prompt:'Draw one centered monochrome outline icon. Concept: pump bottle',deadlineMs:90000,maxOutputTokens:4096,
    options:{type:'image_generation',model:'gpt-image-2.5-flare',action:'generate',output_format:'png',size:'1024x1024',quality:'low',background:'transparent'}};
  const call=(result:string,status='completed')=>({type:'image_generation_call',status,result});
  const imageReply=(...output:unknown[])=>Response.json({object:'response',model:'gpt-6-luna',status:'completed',output});
  const image=(result:string='default')=>readToolResult(imageReply(call(result==='default'?drawing():result)),imagePlan,credential);
  it('returns a completed image with a companion refusal message',async()=>{
    const refusal={type:'message',role:'assistant',status:'completed',content:[{type:'refusal',refusal:'I cannot help.'}]};
    await expect(readToolResult(imageReply(call(drawing()),refusal),imagePlan,credential))
      .resolves.toMatchObject({tool:'image_generation',format:'alpha48',draft:expect.stringMatching(/^[A-Za-z0-9+/]{3072}$/),model:'gpt-6-luna'});
  });
  it('returns a completed image with a companion message still in progress',async()=>{
    const pending={type:'message',role:'assistant',status:'in_progress',content:[{type:'output_text',text:'Here is your icon'}]};
    await expect(readToolResult(imageReply(call(drawing()),pending),imagePlan,credential))
      .resolves.toMatchObject({tool:'image_generation',format:'alpha48'});
  });
  it('returns a replay-shaped image reply: reasoning, generating call and empty caption',async()=>{
    const replay={type:'response',output:[
      {type:'reasoning',summary:[]},call(drawing()),
      {type:'image_generation_call',status:'generating'},
      {type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'',annotations:[]}]}]};
    const reply=Response.json({...replay,object:'response',model:'gpt-6-luna',status:'completed',usage:{output_tokens:204}});
    await expect(readToolResult(reply,imagePlan,credential))
      .resolves.toMatchObject({tool:'image_generation',format:'alpha48'});
  });
  it('still refuses a second completed image call or a missing image call',async()=>{
    await expect(readToolResult(imageReply(call(drawing()),call(drawing())),imagePlan,credential)).rejects.toMatchObject({code:'invalid_result'});
    await expect(readToolResult(imageReply(call(drawing(),'generating')),imagePlan,credential)).rejects.toMatchObject({code:'invalid_result'});
  });
  it('accepts a dated snapshot of the plan model and rejects a different model',async()=>{
    const dated=Response.json({object:'response',model:'gpt-6-luna-2026-01-01',status:'completed',output:[call(drawing())]});
    await expect(readToolResult(dated,imagePlan,credential)).resolves.toMatchObject({tool:'image_generation',model:'gpt-6-luna'});
    for(const variant of ['gpt-6-luna-mini','gpt-6-luna-extra-model','gpt-6-luna-2026','gpt-6']){
      const other=Response.json({object:'response',model:variant,status:'completed',output:[call(drawing())]});
      await expect(readToolResult(other,imagePlan,credential)).rejects.toMatchObject({code:'invalid_result',stage:'envelope_model'});
    }
  });
  it('logs envelope and parse stages before rethrowing',async()=>{
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
    try {
      const bad=Response.json({object:'response',model:'gpt-6-luna-mini',status:'completed',output:[call(drawing())]});
      await expect(readToolResult(bad,imagePlan,credential)).rejects.toMatchObject({stage:'envelope_model'});
      expect(warn).toHaveBeenCalledWith('pulse_tool_result_invalid','envelope_model','image_generation','targeted=true');
      const broken=new Response('not json',{status:200,headers:{'content-type':'application/json'}});
      await expect(readToolResult(broken,imagePlan,credential)).rejects.toMatchObject({stage:'envelope_json'});
    } finally {warn.mockRestore();}
  });
  it('accepts whitespace-wrapped base64 for the image',async()=>{
    const wrapped=drawing().replace(/.{76}/g,'$&\n');
    await expect(image(wrapped)).resolves.toMatchObject({tool:'image_generation',format:'alpha48'});
  });
  it('keeps a non-canonical or empty base64 payload invalid',async()=>{
    const value=drawing();
    await expect(image(value.slice(0,-4))).rejects.toMatchObject({code:'invalid_result'});
    await expect(image(value.slice(0,-1)+'!')).rejects.toMatchObject({code:'invalid_result'});
    await expect(image('    ')).rejects.toMatchObject({code:'invalid_result'});
  });
  it('still rejects a PNG whose header differs from the requested 1024 square RGBA draft',async()=>{
    const bytes=Buffer.from(drawing(),'base64');
    const wrong=Buffer.from(bytes);wrong[20]=0x02;
    const error=await image(wrong.toString('base64')).then(()=>null,reason=>reason);
    expect(error).toMatchObject({code:'invalid_result'});
    expect((error as {stage?:string}).stage).toBe('png_size');
  });
  it('marks an iconMask rejection with the png_mask stage without changing its body',async()=>{
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
    try {
      const error=await image(drawing('clipped')).then(()=>null,reason=>reason);
      expect(error).toMatchObject({code:'invalid_result'});
      expect((error as {stage?:string}).stage).toBe('png_mask');
      expect(Object.keys(error).sort()).toEqual(['code','details']);
      expect(error.body).toEqual({code:'invalid_result',message:expect.any(String),source:'local',mayHaveBeenCharged:true});
      expect(warn).toHaveBeenCalledWith('pulse_tool_result_invalid','png_mask','image_generation','targeted=true');
    } finally {warn.mockRestore();}
  });
  it('still rejects an image larger than six MiB of base64',async()=>{
    await expect(image('A'.repeat(6*1024*1024+4))).rejects.toMatchObject({code:'invalid_result'});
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
      {type:'output_text',text:'Met',annotations:[{...annotation,end_index:3}]},
      {type:'output_text',text:'ro history',annotations:[]}]};
    const result=await readToolResult(reply(lookup,split),searchPlan,credential);
    expect(result).toMatchObject({tool:'web_search',text:'Metro history',
      citations:[{start:0,end:3,url,title:'History'}]});
  });
  it('logs parse-stage failures from the shared URL check',async()=>{
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
    try {
      const bad='https://1.2.3.4/x';
      const replyBad=reply({...lookup,action:{type:'search',sources:[{type:'url',url:bad}]}},{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'Metro history',annotations:[{type:'url_citation',start_index:0,end_index:5,url:bad,title:'History'}]}]});
      const error=await readToolResult(replyBad,searchPlan,credential).then(()=>null,reason=>reason);
      expect(error).toMatchObject({code:'invalid_result',stage:'parse'});
      expect(warn).toHaveBeenCalledWith('pulse_tool_result_invalid','parse','web_search','targeted=' + ('target' in searchPlan && !!searchPlan.target));
    } finally {warn.mockRestore();}
  });
  it('remaps a second-part citation by its offset in the joined text',async()=>{
    const partA='Metro ';
    const partB='history today';
    const split={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:partA,annotations:[]},
      {type:'output_text',text:partB,annotations:[{type:'url_citation',start_index:0,end_index:7,url,title:'History'}]}]};
    const result=await readToolResult(reply(lookup,split),searchPlan,credential);
    expect(result).toMatchObject({tool:'web_search',text:'Metro history today',
      citations:[{start:6,end:13,url,title:'History'}]});
    if(!('citations' in result)) throw new Error('expected citations');
    expect(result.text.slice(result.citations[0].start,result.citations[0].end)).toBe('history');
  });
  it('keeps citations from both parts in order',async()=>{
    const split={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:'Met',annotations:[{...annotation,end_index:3}]},
      {type:'output_text',text:'ro history',annotations:[{type:'url_citation',start_index:3,end_index:10,url,title:'Second'}]}]};
    const result=await readToolResult(reply(lookup,split),searchPlan,credential);
    if(!('citations' in result)) throw new Error('expected citations');
    expect(result.citations).toEqual([
      {start:0,end:3,url,title:'History'},
      {start:6,end:13,url,title:'Second'}]);
    expect(result.text.slice(result.citations[1].start,result.citations[1].end)).toBe('history');
  });
  it('feeds the public history result through sourcedResult',async()=>{
    const data={name:'Metro',region:'Toronto',founded:1947};
    const json=JSON.stringify(data);
    const mark=`([metro.example](${url}))`;
    const text=json+'\n'+mark;
    const split={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:json,annotations:[]},
      {type:'output_text',text:'\n'+mark,annotations:[{type:'url_citation',start_index:1,end_index:1+mark.length,url,title:'About'}]}]};
    const result=await readToolResult(reply(lookup,split),searchPlan,credential);
    expect(sourcedResult({name:'Metro',region:'Toronto',topic:'history',purpose:'learn'},result))
      .toMatchObject({evidence:{name:'Metro',region:'Toronto',topic:'history',founded:1947,url}});
  });
  it('rejects a split part whose citation span falls outside the part',async()=>{
    const split={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:'Met',annotations:[{...annotation,start_index:0,end_index:9}]},
      {type:'output_text',text:'ro history',annotations:[]}]};
    await expect(readToolResult(reply(lookup,split),searchPlan,credential)).rejects.toMatchObject({code:'invalid_result'});
  });
  it('rejects a single-part reply whose annotations field is omitted',async()=>{
    const single={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:'Metro history'}]};
    await expect(readToolResult(reply(lookup,single),searchPlan,credential))
      .rejects.toMatchObject({code:'invalid_result'});
  });
  it('rejects an unannotated split claim without falling back to a plain-text result',async()=>{
    const split={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:'Met'},
      {type:'output_text',text:'ro history',annotations:[]}]};
    await expect(readToolResult(reply(lookup,split),searchPlan,credential))
      .rejects.toMatchObject({code:'invalid_result'});
    const bare={type:'message',role:'assistant',status:'completed',content:[
      {type:'output_text',text:'Met'},
      {type:'output_text',text:'ro history'}]};
    await expect(readToolResult(reply(lookup,bare),searchPlan,credential))
      .rejects.toMatchObject({code:'invalid_result'});
  });
});
