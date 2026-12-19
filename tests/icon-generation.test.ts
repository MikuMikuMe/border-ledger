import {describe,it,expect,vi} from 'vitest';
import {inflateSync} from 'node:zlib';
import {encodeAlpha,maskUri} from '../shared/icon-png';
import {IconGeneration} from '../shared/icon-generation';
import {panelLines,technicalLines} from '../shared/icon-panel';
import {iconCopy} from '../shared/icon-copy';

function fixture(){
  const save=vi.fn(),close=vi.fn(),setChoice=vi.fn(),notify=vi.fn();
  const category={name:'Rent',categoryId:'rent'};
  const send=vi.fn(async({change}:any)=>({version:1,operation:'preview',userId:'u',ledgerId:'l',
    disclosure:{...change,endpoint:'https://api.openai.com/v1/responses',model:'gpt-6-luna',prompt:'Outline. Concept: House',configurationRevision:'qa',
      options:{type:'image_generation',model:'gpt-image-2.5-flare',action:'generate',size:'1024x1024',background:'transparent',quality:'low',output_format:'png'},
      maxOutputTokens:1024,deadlineMs:90000,maxToolCalls:1,mayCharge:true,accountAccess:'unverified'},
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
    expect(technicalLines(editor,copy)).toEqual(['Generate image · 1024x1024 PNG','Background · Transparent','Quality · Low','Time limit · 90 s','Output limit · 1024 tokens']);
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
