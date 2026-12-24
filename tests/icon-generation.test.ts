import {describe,it,expect,vi} from 'vitest';
import {inflateSync} from 'node:zlib';
import {encodeAlpha,maskUri} from '../shared/icon-png';
import {IconGeneration} from '../shared/icon-generation';
import {panelActions,panelLines,technicalLines} from '../shared/icon-panel';
import {toolMessages} from '../shared/pulse-tools';
import {localeTags} from '../shared/i18n/locales';
import {iconCopy} from '../shared/icon-copy';

function fixture(){
  const save=vi.fn(),close=vi.fn(),setChoice=vi.fn(),notify=vi.fn();
  const category={name:'Rent',categoryId:'rent'};
  const send=vi.fn(async({change}:any)=>({version:1,operation:'preview',userId:'u',ledgerId:'l',
    disclosure:{...change,endpoint:'https://api.openai.com/v1/responses',model:'gpt-6-luna',prompt:'Outline. Concept: House',configurationRevision:'qa',
      options:{type:'image_generation',model:'gpt-image-2.5-flare',action:'generate',size:'1024x1024',background:'transparent',quality:'low',output_format:'png'},
      maxOutputTokens:4096,deadlineMs:90000,maxToolCalls:1,mayCharge:true,accountAccess:'unverified'},
    proof:{nonce:'a'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300,previewHash:'a'.repeat(64)}}));
  const editor=new IconGeneration({category,save,close,setChoice,notify,send:send as never});
  return {editor,send,save,close,setChoice};
}

describe('Icon generation state',()=>{
  it('only sends approved generic concepts and ignores late completion after stop',async()=>{
    const {editor,send,save,setChoice}=fixture();
    editor.start('image_generation');
    expect(editor.concept).toBe('House');
    expect(send).not.toHaveBeenCalled();
    await editor.preview();
    expect(editor.stage).toBe('review');
    const work=editor.confirm();
    void editor.confirm();
    expect(send).toHaveBeenCalledTimes(2);
    editor.stop();
    await work;
    expect(editor.stage).toBe('error');
    expect(editor.error?.code).toBe('stopped');
    expect(save).not.toHaveBeenCalled();expect(setChoice).not.toHaveBeenCalled();
  });
  it('keeps consent and the exact prompt visible apart from technical limits',async()=>{
    const {editor,send,save}=fixture();
    editor.start('image_generation');
    await editor.preview();
    const copy=iconCopy('en');
    const summary=panelLines(editor,copy).join('\n');
    for(const label of ['may charge','unverified','gpt-6-luna','gpt-image-2.5-flare','https://api.openai.com/v1/responses','Outline. Concept: House','No reference image']){
      expect(summary).toContain(label);
    }
    expect(summary).not.toMatch(/max_output_tokens|1024x1024|90 s/);
    expect(technicalLines(editor,copy)).toEqual(['Generate image · 1024x1024 PNG','Background · Transparent','Quality · Low','Time limit · 90 s','Output limit · 4096 tokens']);
    expect(send).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });
  it('abandons a pending review without erasing the current choice',async()=>{
    const {editor,save,setChoice}=fixture();
    editor.start('image_generation');
    const pending=editor.preview();
    editor.keep();
    await pending;
    expect(editor.stage).toBe('idle');
    expect(save).not.toHaveBeenCalled();expect(setChoice).not.toHaveBeenCalled();
  });
  it('asks before the first preview when no yes is saved',async()=>{
    const events:string[]=[];
    const save=vi.fn(),close=vi.fn(),setChoice=vi.fn(),notify=vi.fn();
    const send=vi.fn(async({change}:any)=>{events.push('preview');return {version:1,operation:'preview',userId:'u',ledgerId:'l',
      disclosure:{...change,endpoint:'https://api.openai.com/v1/responses',model:'gpt-6-luna',prompt:'Outline. Concept: House',configurationRevision:'qa',
        options:{type:'image_generation',model:'gpt-image-2.5-flare',action:'generate',size:'1024x1024',background:'transparent',quality:'low',output_format:'png'},
        maxOutputTokens:4096,deadlineMs:90000,maxToolCalls:1,mayCharge:true,accountAccess:'unverified'},
      proof:{nonce:'a'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300,previewHash:'a'.repeat(64)}};});
    const store={async allowed(){return false;},async save(){events.push('saved');return {} as never;}};
    const settings={userId:'u',ledgerId:'l',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]};
    const editor=new IconGeneration({category:{name:'Rent',categoryId:'rent'},save,close,setChoice,notify,send:send as never,
      consent:{store:store as never,read:async()=>settings as never,revision:async()=>'qa',
        prompt:async()=>{events.push('question');return true;},
        labels:{title:'Allow AI?',message:'OpenAI will receive.',allow:'Allow',cancel:'Cancel'}}});
    editor.start('image_generation');
    await editor.preview();
    expect(editor.stage).toBe('review');
    expect(events).toEqual(['question','saved','preview']);
  });
  it('sends nothing when the person declines before the preview',async()=>{
    const save=vi.fn(),close=vi.fn(),setChoice=vi.fn(),notify=vi.fn();
    const send=vi.fn(async()=>{throw new Error('must not send');});
    const store={async allowed(){return false;},async save(){throw new Error('must not save');}};
    const settings={userId:'u',ledgerId:'l',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]};
    const editor=new IconGeneration({category:{name:'Rent',categoryId:'rent'},save,close,setChoice,notify,send:send as never,
      consent:{store:store as never,read:async()=>settings as never,revision:async()=>'qa',
        prompt:async()=>false,
        labels:{title:'Allow AI?',message:'OpenAI will receive.',allow:'Allow',cancel:'Cancel'}}});
    editor.start('image_generation');
    await editor.preview();
    expect(send).not.toHaveBeenCalled();
    expect(editor.stage).toBe('concept');
    expect(editor.error).toBeUndefined();
  });
  it('offers Suggest a preset from the error stage and starts that tool in one tap',async()=>{
    const send=vi.fn(async()=>({version:1,operation:'preview',error:{code:'invalid_result',source:'provider',mayHaveBeenCharged:true,reason:'Bad result.',providerCode:'invalid_result',requestId:'req_1234abcd'}}));
    const editor=new IconGeneration({category:{name:'Rent',categoryId:'rent'},save:vi.fn(),close:vi.fn(),setChoice:vi.fn(),notify:vi.fn(),send:send as never});
    editor.start('image_generation');
    await editor.preview();
    expect(editor.stage).toBe('error');
    expect(editor.error?.code).toBe('invalid_result');
    expect(editor.error?.mayHaveBeenCharged).toBe(false);
    const copy=iconCopy('en');
    const actions=panelActions(editor,copy,false);
    const labels=actions.map(action=>action.label);
    expect(labels).toContain('Suggest a preset');
    expect(labels).toContain('Try again');
    expect(labels).toContain('Keep current');
    expect(actions.find(action=>action.label==='Suggest a preset')?.primary).toBe(true);
    expect(actions.find(action=>action.label==='Try again')?.primary).toBeFalsy();
    actions.find(action=>action.label==='Suggest a preset')?.run();
    expect(editor.tool).toBe('icon_suggestion');
    expect(editor.stage).toBe('concept');
  });
  it('keeps Try again primary for other errors but still offers a preset',async()=>{
    const send=vi.fn(async()=>({version:1,operation:'preview',error:{code:'unavailable',source:'local',mayHaveBeenCharged:false}}));
    const editor=new IconGeneration({category:{name:'Rent',categoryId:'rent'},save:vi.fn(),close:vi.fn(),setChoice:vi.fn(),notify:vi.fn(),send:send as never});
    editor.start('image_generation');
    await editor.preview();
    expect(editor.stage).toBe('error');
    const copy=iconCopy('en');
    const actions=panelActions(editor,copy,false);
    expect(actions.map(action=>action.label)).toEqual(['Try again','Suggest a preset','Keep current']);
    expect(actions[0].primary).toBe(true);
    expect(actions[1].primary).toBeFalsy();
  });
  it('shows a consent failure before preview as an error and sends nothing',async()=>{
    const send=vi.fn(async()=>{throw new Error('must not send');});
    const read=vi.fn(async()=>{throw new Error('read failed');});
    const editor=new IconGeneration({category:{name:'Rent',categoryId:'rent'},save:vi.fn(),close:vi.fn(),setChoice:vi.fn(),notify:vi.fn(),send:send as never,
      consent:{store:{async allowed(){return false;},async save(){throw new Error('must not save');}} as never,read:read as never,revision:async()=>'qa',
        prompt:async()=>true,labels:{title:'Allow AI?',message:'OpenAI will receive.',allow:'Allow',cancel:'Cancel'}}});
    editor.start('image_generation');
    await editor.preview();
    expect(send).not.toHaveBeenCalled();
    expect(editor.stage).toBe('error');
    expect(editor.error).toMatchObject({code:'unavailable',mayHaveBeenCharged:false,source:'local'});
    expect(panelLines(editor,iconCopy('en'))).toContain('The provider is unavailable.');
  });
  it('stays closed when a pending consent read fails after the editor was kept',async()=>{
    let reject!: (error: Error) => void;
    const read=vi.fn(() => new Promise((_, fail) => { reject = fail; }));
    const editor=new IconGeneration({category:{name:'Rent',categoryId:'rent'},save:vi.fn(),close:vi.fn(),setChoice:vi.fn(),notify:vi.fn(),send:vi.fn() as never,
      consent:{store:{async allowed(){return false;},async save(){return {} as never;}} as never,read:read as never,revision:async()=>'qa',
        prompt:async()=>true,labels:{title:'Allow AI?',message:'OpenAI will receive.',allow:'Allow',cancel:'Cancel'}}});
    editor.start('image_generation');
    const pending=editor.preview();
    editor.keep();
    expect(editor.stage).toBe('idle');
    reject(new Error('read failed'));
    await pending;
    expect(editor.stage).toBe('idle');
    expect(editor.error).toBeUndefined();
  });
  it('shows a consent failure on confirm as an error and sends nothing',async()=>{
    const {editor,send}=fixture();
    (send as any).mockImplementationOnce(async({change}:any)=>({version:1,operation:'preview',userId:'u',ledgerId:'l',
      disclosure:{...change,endpoint:'https://api.openai.com/v1/responses',model:'gpt-6-luna',prompt:'Outline. Concept: House',configurationRevision:'qa',
        options:{type:'image_generation',model:'gpt-image-2.5-flare',action:'generate',size:'1024x1024',background:'transparent',quality:'low',output_format:'png'},
        maxOutputTokens:1024,deadlineMs:90000,maxToolCalls:1,mayCharge:true,accountAccess:'unverified'},
      proof:{nonce:'a'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300,previewHash:'a'.repeat(64)}}));
    editor.start('image_generation');
    await editor.preview();
    expect(editor.stage).toBe('review');
    (editor as any).services.consent={store:{async allowed(){throw new Error('allowed failed');},async save(){throw new Error('must not save');}},prompt:async()=>true,labels:{title:'Allow AI?',message:'OpenAI will receive.',allow:'Allow',cancel:'Cancel'},read:async()=>({sharing:[]}),revision:async()=>'qa'};
    await editor.confirm();
    expect(editor.stage).toBe('error');
    expect(editor.error).toMatchObject({code:'unavailable',mayHaveBeenCharged:false,source:'local'});
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('keeps the provider charge flag on a failed confirm',async()=>{
    const send=vi.fn()
      .mockResolvedValueOnce({version:1,operation:'preview',userId:'u',ledgerId:'l',
        disclosure:{kind:'tool',provider:'openai',tool:'image_generation',concept:'House',target:{categoryId:'rent',revision:0},endpoint:'https://api.openai.com/v1/responses',model:'gpt-6-luna',prompt:'Outline. Concept: House',configurationRevision:'qa',
          options:{type:'image_generation',model:'gpt-image-2.5-flare',action:'generate',size:'1024x1024',background:'transparent',quality:'low',output_format:'png'},
          maxOutputTokens:1024,deadlineMs:90000,maxToolCalls:1,mayCharge:true,accountAccess:'unverified'},
        proof:{nonce:'a'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300,previewHash:'a'.repeat(64)}})
      .mockResolvedValueOnce({version:1,operation:'confirm',error:{code:'invalid_result',source:'provider',mayHaveBeenCharged:true}});
    const editor=new IconGeneration({category:{name:'Rent',categoryId:'rent'},save:vi.fn(),close:vi.fn(),setChoice:vi.fn(),notify:vi.fn(),send:send as never});
    editor.start('image_generation');
    await editor.preview();
    await editor.confirm();
    expect(editor.stage).toBe('error');
    expect(editor.error?.code).toBe('invalid_result');
    expect(editor.error?.mayHaveBeenCharged).toBe(true);
  });
  it('localizes every tool failure message through iconCopy',()=>{
    for(const locale of localeTags){
      const copy=iconCopy(locale);
      for(const message of Object.values(toolMessages)){
        const localized=copy(message);
        if(locale==='en')expect(localized).toBe(message);
        else if(locale.startsWith('zh')||locale==='ja')expect(localized).not.toBe(message);
        else expect(localized).not.toBe(message);
      }
    }
    expect(iconCopy('zh-Hans')(toolMessages.not_configured)).not.toBe(toolMessages.not_configured);
  });
  it('builds local grayscale PNGs from bounded alpha bytes only',()=>{
    const mask=Uint8Array.from({length:2304},(_,i)=>i%256);
    const uri=maskUri(encodeAlpha(mask));
    const bytes=Buffer.from(uri.split(',')[1],'base64');
    expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
    const pixels=inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33)));
    expect(pixels.length).toBe(48*97);
    for(let y=0;y<48;y++)for(let x=0;x<48;x++){
      expect(pixels[y*97+2*x+2]).toBe(mask[y*48+x]);
    }
    expect(()=>maskUri('https://example.test')).toThrow();
  });
});
