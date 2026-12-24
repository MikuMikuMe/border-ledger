import {describe,expect,it,vi} from 'vitest';
import {createRequire} from 'node:module';

const shared=vi.hoisted(()=>({
  alert:vi.fn<(title:string,message:string,buttons:Array<{text:string;style?:string;onPress?:()=>void}>)=>void>(),
  native:{scan:vi.fn<()=>Promise<string|null>>(),scanForCloud:vi.fn<()=>Promise<string|null>>(),execute:vi.fn<(command:string,payload:string)=>Promise<string>>(),executePulse:vi.fn<(body:string)=>Promise<string>>()},
  settingsPayload:'{}',
  ocrSettingsPayload:'null',
  sharing:[] as Array<{provider:string;configurationRevision:string;merchantSummary:boolean;transactionDetails:boolean}>,
  pulseFail:false,
}));
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('../mobile/node_modules/react');
const {act,create}=require('react-test-renderer');

vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Alert:{alert:shared.alert},
  NativeModules:{NativeReceiptScanner:{scan:()=>shared.native.scan(),scanForCloud:()=>shared.native.scanForCloud()}},
  Text:'Text',View:'View',Pressable:'Pressable',ActivityIndicator:'ActivityIndicator',TextInput:'TextInput',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',
  AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(value:unknown)=>value},
}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:{execute:(command:string,payload:string)=>shared.native.execute(command,payload),executePulse:(body:string)=>shared.native.executePulse(body)}}));

const {ReceiptScan}=await import('../mobile/src/features/finance/ReceiptScan');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);

function pulseSettings(revision:number){return {userId:'owner',ledgerId:'personal',revision,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:shared.sharing,memory:[]};}
async function pulseReply(body:string){
  if(shared.pulseFail)throw new Error('offline');
  const sent=JSON.parse(body);
  if(sent.operation==='read')return JSON.stringify({version:1,operation:'read',settings:pulseSettings(1)});
  if(sent.operation==='preview')return JSON.stringify({version:1,operation:'preview',userId:'owner',ledgerId:'personal',disclosure:sent.change,proof:{previewHash:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+60,nonce:'b'.repeat(36)}});
  if(sent.operation==='edit'&&sent.change?.sharing){shared.sharing=[sent.change.sharing];return JSON.stringify({version:1,operation:'edit',settings:pulseSettings(2)});}
  return JSON.stringify({version:1,operation:sent.operation,settings:pulseSettings(2)});
}
function nativeExecute(command:string){
  if(command==='settings')return shared.settingsPayload;
  if(command==='ocr_settings')return shared.ocrSettingsPayload;
  return JSON.stringify({suggestion:{merchant:'AI SHOP',date:'2026-11-20',amount:'13.50',currency:'CAD'},amountConflict:false});
}
function resetNative(settingsPayload='{}') {
  shared.alert.mockClear();
  shared.settingsPayload=settingsPayload;
  shared.ocrSettingsPayload='null';
  shared.sharing=[];
  shared.pulseFail=false;
  shared.native.executePulse.mockReset().mockImplementation(pulseReply);
  shared.native.scan.mockReset().mockResolvedValue('COFFEE SHOP\n2026-11-20\nTOTAL 12.50');
  shared.native.scanForCloud.mockReset().mockResolvedValue(null);
  shared.native.execute.mockReset().mockImplementation(async(command:string)=>nativeExecute(command));
}

async function renderScan(overrides: Record<string, unknown>={}) {
  const onResult=vi.fn(),onBusy=vi.fn();
  let tree:any;
  await act(async()=>{tree=create(React.createElement(ReceiptScan,{dark:false,disabled:false,allowRescan:true,onResult,onBusy,...overrides}));});
  if(!overrides.preparing)await act(async()=>{tree.root.findByProps({accessibilityLabel:'Receipt options'}).props.onPress();});
  return {tree,onResult,onBusy};
}

async function scan(tree:any) {
  await act(async()=>{tree.root.findByProps({accessibilityLabel:'Scan again'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
}
function alertButton(text:string) {
  return shared.alert.mock.lastCall?.[2].find(button=>button.text===text);
}
async function openConsent(tree:any) {
  await act(async()=>{tree.root.findByProps({accessibilityLabel:'Improve with AI'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
  return alertButton('Allow')?.onPress;
}
async function readyForConsent() {
  resetNative(JSON.stringify({configurations:[{provider:'openai',model:'gpt',revision:'r1'}]}));
  const rendered=await renderScan();
  await scan(rendered.tree);
  const send=await openConsent(rendered.tree);
  if(!send)throw new Error('The receipt consent action was not rendered.');
  shared.native.execute.mockClear();
  return {...rendered,send};
}
async function scanRemoteReceipt(amountConflict:boolean) {
  resetNative();shared.ocrSettingsPayload=JSON.stringify({provider:'azure',endpoint:'https://receipt.cognitiveservices.azure.com',model:'',revision:'r1'});
  shared.native.scanForCloud.mockResolvedValue(JSON.stringify({text:'STORE\nTOTAL 12.50',image:'/9j/2Q==',contentType:'image/jpeg'}));
  shared.native.execute.mockImplementation(async(command:string)=>command==='ocr_settings'?shared.ocrSettingsPayload:command==='ocr_scan'?JSON.stringify({suggestion:{merchant:'Store',date:null,amount:amountConflict?null:'12.50',currency:null},deletionRequested:true,amountConflict}):'{}');
  const rendered=await renderScan();await act(async()=>{rendered.tree.root.findByProps({accessibilityLabel:'Scan with OCR provider'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
  await act(async()=>{alertButton('Allow')?.onPress?.();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
  return rendered;
}

describe('mobile receipt scanner safety',()=>{
  it('starts the local picker once from the Activity shortcut', async()=>{
    resetNative();
    const {tree,onResult}=await renderScan({preparing:true,onInitialCancel:vi.fn(),onEnterManually:vi.fn()});
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
    expect(shared.native.scan).toHaveBeenCalledOnce();
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({merchant:'COFFEE SHOP',amount:'12.50'}));
    expect(shared.native.execute).not.toHaveBeenCalledWith('receipt',expect.any(String));
    expect(shared.native.execute).not.toHaveBeenCalledWith('ocr_scan',expect.any(String));
    act(()=>tree.unmount());
  });
  it('closes an initial canceled picker without staging a suggestion', async()=>{
    resetNative();
    shared.native.scan.mockResolvedValue(null);
    const onInitialCancel=vi.fn();
    const {tree,onResult}=await renderScan({preparing:true,onInitialCancel,onEnterManually:vi.fn()});
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
    expect(onInitialCancel).toHaveBeenCalledOnce();
    expect(onResult).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it.each(['permission denied','empty recognition','scanner offline'])('can recover from %s without submitting data',async outcome=>{
    resetNative();
    if(outcome==='permission denied')shared.native.scan.mockRejectedValueOnce({code:'permission_denied'});
    else if(outcome==='scanner offline')shared.native.scan.mockRejectedValueOnce({code:'scanner_offline'});
    else shared.native.scan.mockResolvedValueOnce('  ');
    const onEnterManually=vi.fn();
    const {tree,onResult}=await renderScan({preparing:true,onEnterManually});
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
    if(outcome==='scanner offline')expect(JSON.stringify(tree.toJSON())).toContain('Connect to the internet to set up receipt scanning, or enter the details manually.');
    expect(tree.root.findByProps({accessibilityLabel:'Try again'})).toBeTruthy();
    act(()=>tree.root.findByProps({accessibilityLabel:'Enter manually'}).props.onPress());
    expect(onEnterManually).toHaveBeenCalledOnce();
    expect(onResult).not.toHaveBeenCalled();
    expect(shared.native.execute).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('allows only one outstanding scan from a repeated press',async()=>{
    resetNative();
    let finish!:(value:string|null)=>void;
    shared.native.scan.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const {tree,onResult}=await renderScan();
    const press=tree.root.findByProps({accessibilityLabel:'Scan again'}).props.onPress;
    act(()=>{press();press();});
    expect(shared.native.scan).toHaveBeenCalledOnce();
    act(()=>tree.unmount());
    await act(async()=>{finish('STORE\nTOTAL CAD 13.50');});
    expect(onResult).not.toHaveBeenCalled();
    expect(shared.native.execute).not.toHaveBeenCalledWith('receipt',expect.any(String));
  });
  it('warns and requires manual amount entry when text AI disagrees',async()=>{
    const {tree,onResult,send}=await readyForConsent();
    shared.native.execute.mockResolvedValue(JSON.stringify({suggestion:{merchant:'Shop',date:null,amount:null,currency:null},amountConflict:true}));
    await act(async()=>{send?.();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({amount:null}),false,true);
    expect(JSON.stringify(tree.toJSON())).toContain('totals disagree');act(()=>tree.unmount());
  });
  it('asks once before scanning an image for a remote OCR provider',async()=>{
    resetNative(JSON.stringify({configurations:[{provider:'openai',model:'gpt',revision:'r'}]}));shared.ocrSettingsPayload=JSON.stringify({provider:'azure',endpoint:'https://receipt.cognitiveservices.azure.com',model:'',revision:'r1'});
    const {tree}=await renderScan();
    await scan(tree);
    await act(async()=>{tree.root.findByProps({accessibilityLabel:'Scan with OCR provider'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
    expect(shared.native.scanForCloud).not.toHaveBeenCalled();
    const send=alertButton('Allow')?.onPress;expect(send).toBeDefined();
    await act(async()=>{send?.();await Promise.resolve();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(shared.native.scanForCloud).toHaveBeenCalledOnce();
    expect(shared.native.execute).not.toHaveBeenCalledWith('ocr_scan',expect.any(String));
    act(()=>tree.unmount());
  });
  it.each([
    {provider:'azure',name:'Microsoft',endpoint:'https://receipt.cognitiveservices.azure.com'},
    {provider:'openai',name:'OpenAI',endpoint:'https://api.openai.com/v1/chat/completions'},
    {provider:'anthropic',name:'Anthropic',endpoint:'https://api.anthropic.com/v1/messages'},
  ])('sends the $provider image only after the one-time AI consent',async({provider,name,endpoint})=>{
    resetNative(JSON.stringify({configurations:[{provider:'openai',model:'gpt',revision:'r'}]}));
    const revision=`reviewed-${provider}`;
    shared.ocrSettingsPayload=JSON.stringify({provider,endpoint,model:provider==='azure'?'':'test-vision',revision});
    const capture={text:'STORE\nTOTAL 12.50',image:'/9j/2Q==',contentType:'image/jpeg'};
    shared.native.scanForCloud.mockResolvedValue(JSON.stringify(capture));
    const {tree,onResult}=await renderScan();
    await scan(tree);
    const open=async()=>act(async()=>{tree.root.findByProps({accessibilityLabel:'Scan with OCR provider'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
    try {
      await open();
      expect(shared.alert.mock.lastCall?.[0]).toBe('Allow AI?');
      expect(shared.alert.mock.lastCall?.[1]).toContain(name+' will receive what you choose to use here.');
      expect(alertButton('Cancel')?.style).toBe('cancel');
      expect(shared.native.scanForCloud).not.toHaveBeenCalled();
      expect(shared.native.execute).not.toHaveBeenCalledWith('ocr_scan',expect.any(String));

      await open();
      const send=alertButton('Allow')?.onPress;
      if(!send)throw new Error('The image consent action was not rendered.');
      await act(async()=>{send();send();await new Promise(resolve=>setTimeout(resolve,0));});
      expect(shared.native.scanForCloud).toHaveBeenCalledOnce();
      const uploads=shared.native.execute.mock.calls.filter(([command])=>command==='ocr_scan');
      expect(uploads).toEqual([['ocr_scan',JSON.stringify({configurationRevision:revision,...capture,confirmed:true})]]);
      expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({amount:'13.50'}),false,false);
    } finally {act(()=>tree.unmount());}
  });
  it('marks a conflicting total for manual entry',async()=>{
    const {tree,onResult}=await scanRemoteReceipt(true);
    expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({amount:null}),false,true);
    expect(JSON.stringify(tree.toJSON())).toContain('totals disagree');act(()=>tree.unmount());
  });
  it('applies an empty local suggestion when a provider capture has no local text',async()=>{
    resetNative();shared.ocrSettingsPayload=JSON.stringify({provider:'azure',endpoint:'https://receipt.cognitiveservices.azure.com',model:'',revision:'r1'});
    shared.native.scanForCloud.mockResolvedValue(JSON.stringify({text:'',image:'/9j/2Q==',contentType:'image/jpeg'}));
    shared.native.execute.mockImplementation(async(command:string)=>command==='ocr_settings'?shared.ocrSettingsPayload:command==='ocr_scan'?JSON.stringify({suggestion:{merchant:'Second',date:null,amount:null,currency:null},deletionRequested:true,amountConflict:false}):'{}');
    const {tree,onResult}=await renderScan();act(()=>tree.root.findByProps({accessibilityLabel:'Scan with OCR provider'}).props.onPress());
    await act(async()=>{tree.root.findByProps({accessibilityLabel:'Scan with OCR provider'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
    await act(async()=>{alertButton('Allow')?.onPress?.();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({amount:null}));
    act(()=>tree.unmount());
  });
  it('offers retake guidance if the recognized receipt is missing key details',async()=>{
    resetNative();
    shared.native.scan.mockResolvedValue('STORE\nSUBTOTAL 12.00');
    const {tree,onResult}=await renderScan();
    await scan(tree);
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({amount:null}));
    expect(JSON.stringify(tree.toJSON())).toContain('try another photo');
    act(()=>tree.unmount());
  });
  it('keeps malformed provider settings on the local fallback without crashing',async()=>{
    resetNative(JSON.stringify({configurations:'not-an-array'}));
    const {tree}=await renderScan();
    await scan(tree);

    expect(tree.root.findAllByProps({accessibilityLabel:'Improve with AI'})).toHaveLength(0);
    expect(shared.native.execute).toHaveBeenCalledWith('settings','{}');
    act(()=>tree.unmount());
  });

  it('does not send a delayed consent decision after the scanner unmounts',async()=>{
    const {tree,onResult,send}=await readyForConsent();

    act(()=>tree.unmount());
    await act(async()=>{send?.();await Promise.resolve();});

    expect(shared.native.execute).not.toHaveBeenCalledWith('receipt',expect.any(String));
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  it('does not send consent for an older scan after a newer scan starts',async()=>{
    const {tree,send}=await readyForConsent();

    await scan(tree);
    await act(async()=>{send?.();await Promise.resolve();});

    expect(shared.native.execute).not.toHaveBeenCalledWith('receipt',expect.any(String));
    act(()=>tree.unmount());
  });

  it('remains usable after StrictMode replays its effects',async()=>{
    resetNative();
    const onResult=vi.fn(),onBusy=vi.fn();
    let tree:any;
    await act(async()=>{tree=create(React.createElement(React.StrictMode,null,React.createElement(ReceiptScan,{dark:false,disabled:false,allowRescan:true,onResult,onBusy})));});
    await scan(tree);

    expect(onResult).toHaveBeenCalledTimes(1);
    act(()=>tree.unmount());
  });
});

it.each(['permission_denied','unavailable','scanner_offline','malformed','cancel'])('drops prior text and allows manual recovery after a %s rescan',async outcome=>{
  const {tree,onResult,send}=await readyForConsent();
  try {
    if(outcome==='cancel')shared.native.scan.mockResolvedValueOnce(null);
    else if(outcome==='malformed')shared.native.scan.mockResolvedValueOnce('### \uFFFD');
    else shared.native.scan.mockRejectedValueOnce({code:outcome});
    await scan(tree);
    expect(onResult).toHaveBeenCalledOnce();
    expect(tree.root.findAllByProps({accessibilityLabel:'Improve with AI'})).toHaveLength(0);
    if(outcome!=='cancel')expect(tree.root.findByProps({accessibilityLabel:'Enter manually'})).toBeTruthy();
    await act(async()=>{send();await Promise.resolve();});
    expect(shared.native.execute).not.toHaveBeenCalledWith('receipt',expect.any(String));
  } finally {act(()=>tree.unmount());}
});

it('does not merge malformed provider output into the Android draft',async()=>{
  const {tree,onResult,send}=await readyForConsent();
  shared.native.execute.mockResolvedValueOnce(JSON.stringify({suggestion:{amount:'NaN'},amountConflict:false}));
  try {
    await act(async()=>{send();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(onResult).toHaveBeenCalledOnce();
    expect(JSON.stringify(tree.toJSON())).toContain('unavailable');
  } finally {act(()=>tree.unmount());}
});

it('keeps the last valid draft if provider capture has no local details and fails',async()=>{
  resetNative();
  shared.ocrSettingsPayload=JSON.stringify({provider:'azure',endpoint:'https://receipt.cognitiveservices.azure.com',model:'',revision:'r1'});
  shared.native.scanForCloud.mockResolvedValue(JSON.stringify({text:'',image:'/9j/2Q==',contentType:'image/jpeg'}));
  const {tree,onResult}=await renderScan();
  try {
    await scan(tree);
    expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({amount:'12.50'}));
    shared.native.execute.mockRejectedValueOnce(new Error('offline'));
    await act(async()=>{tree.root.findByProps({accessibilityLabel:'Scan with OCR provider'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
    await act(async()=>{alertButton('Allow')?.onPress?.();await new Promise(resolve=>setTimeout(resolve,0));await new Promise(resolve=>setTimeout(resolve,0));});
    expect(onResult).toHaveBeenCalledOnce();
    expect(tree.root.findByProps({accessibilityLabel:'Enter manually'})).toBeTruthy();
  }finally{act(()=>tree.unmount());}
});
