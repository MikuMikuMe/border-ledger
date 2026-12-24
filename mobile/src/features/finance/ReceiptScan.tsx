import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Alert,View} from 'react-native';
import receiptScanner from '../../native/receiptScanner';
import {receiptLabel} from '../../../../shared/i18n/receipt';
import {localReceipt,receiptReview} from '../../../../src/domain/receipt-review';
import {palette} from '../../components/ui/palette';
import {parseReceipt,receiptProviderMessage,receiptScanMessage,type ReceiptSuggestion} from '../../../../src/domain/receipt';
import {Action,Copy} from './FinanceViews';
import {ReceiptOcrSettings,type OcrConfiguration} from './ReceiptOcrSettings';
import {createAiConsentStore,aiConsentMessage} from '../../../../shared/ai-consent';
import {mayUseAi} from '../../../../shared/ai-consent-ui';
import {mobilePulsePreferences} from '../pulse/preferences';

type Configuration={provider:string;model:string;revision:string};
export type ScanFeedback={busy:boolean;message:string};
type Props={dark:boolean;disabled:boolean;preparing?:boolean;allowRescan?:boolean;scanRequest?:number;onLocalStatus?(status:ScanFeedback|null):void;onBusy(value:boolean):void;onResult(value:ReceiptSuggestion,clearMissingDate?:boolean,clearMissingAmount?:boolean):void;onInitialCancel?():void;onEnterManually?():void};
type ScanOperation={busy:boolean};
const supportedProviders=new Set(['openai','anthropic','deepseek']);
function AiControls({dark,configurations,provider,disabled,onProvider,onImprove}:{dark:boolean;configurations:Configuration[];provider:string;disabled:boolean;onProvider(value:string):void;onImprove():void}) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("AI provider")}</Copy>{configurations.map(item=><Action key={item.provider} dark={dark} label={`${item.provider} · ${item.model}`} radio selected={provider===item.provider} disabled={disabled} onPress={()=>onProvider(item.provider)}/>)}<Action dark={dark} label={translateUi("Improve with AI")} disabled={disabled} onPress={onImprove}/></>;
}
function scanFailureMessage(error:unknown,fallback:string):string {
  if((error as {code?:unknown}|null)?.code==='scanner_offline')return 'Connect to the internet to set up receipt scanning, or enter the details manually.';
  return fallback;
}
function providerFailureMessage(error:unknown,submitted:boolean,provider:string):string {
  if(!submitted)return scanFailureMessage(error,'Could not read the image. Try a receipt photo under 3.75 MB.');
  if(provider==='azure')return 'Microsoft analysis was unavailable. Microsoft may retain the image and result for up to 24 hours.';
  return 'Provider analysis was unavailable. You can use local scanning or enter the details manually.';
}
function validString(value:unknown,max:number):value is string {return typeof value==='string' && !!value.trim() && value.length<=max;}
function validProvider(value:unknown):value is string {return validString(value,80) && supportedProviders.has(value);}
function isConfiguration(value:unknown):value is Configuration {
  if(!value || typeof value!=='object')return false;
  const item=value as Record<string,unknown>;
  return validProvider(item.provider) && validString(item.model,160) && validString(item.revision,256);
}
function configurationsFrom(value:unknown):Configuration[] {
  if(!value || typeof value!=='object')return [];
  const configurations=(value as Record<string,unknown>).configurations;
  return Array.isArray(configurations)?configurations.filter(isConfiguration):[];
}
export function ScanStatus({dark,busy,message}:ScanFeedback & {dark:boolean}) {
  const {t:translateUi}=useMobileLanguage();
  if(!busy&&!message)return null;
  return <View accessibilityLiveRegion="polite"><Copy dark={dark}>
    {busy?translateUi("Reading receipt…"):systemMessage(translateUi,message)}
  </Copy></View>;
}
async function executeOcr(action:string,body:string) {const {default:analysis}=await import('../../native/specs/NativeAnalysis');return analysis.execute(action,body);}
function cloudScan(value:unknown):{text:string;image:string;contentType:string}|null {
  if(typeof value!=='string')return null;
  try {const item=JSON.parse(value) as Record<string,unknown>;return typeof item.text==='string' && typeof item.image==='string' && typeof item.contentType==='string'?{text:item.text,image:item.image,contentType:item.contentType}:null;}catch{return null;}
}
export function ReceiptScan({dark,disabled,preparing=false,allowRescan=false,scanRequest=0,onLocalStatus,onBusy,onResult,onInitialCancel,onEnterManually}:Props) {
  const {t:translateUi,language}=useMobileLanguage();

  const [options,setOptions]=useState(false);
  const [local,setLocal]=useState(false);
  const [preview,setPreview]=useState<ReceiptSuggestion|null>(null);
  const [conflict,setConflict]=useState(false);
  const colors=palette(dark);
  const [text,setText]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [configurations,setConfigurations]=useState<Configuration[]>([]),[provider,setProvider]=useState('');
  const [ocrConfiguration,setOcrConfiguration]=useState<OcrConfiguration|null>(null);
  const active=useRef<ScanOperation|null>(null),autoStarted=useRef(false);
  const blocked=useRef(disabled);
  blocked.current=disabled;
  const current=(operation:ScanOperation)=>operation===active.current;
  const canSend=(operation:ScanOperation)=>current(operation)&&!blocked.current;
  useEffect(()=>{onBusy(busy);},[busy,onBusy]);
  useLayoutEffect(()=>{
    active.current={busy:false};
    return()=>{active.current=null;};
  },[]);
  const inline=local&&!!onLocalStatus;
  useLayoutEffect(()=>{onLocalStatus?.(inline?{busy,message}:null);},[inline,busy,message,onLocalStatus]);
  const lastRequest=useRef(scanRequest);
  useEffect(()=>{
    if(lastRequest.current===scanRequest)return;
    lastRequest.current=scanRequest;
    void scan(false);
  },[scanRequest]);
  const shouldAutoStart=preparing&&!disabled;
  useEffect(()=>{
    if(!shouldAutoStart||autoStarted.current)return;
    const timer=setTimeout(()=>{autoStarted.current=true;void scan(true);},0);
    return()=>clearTimeout(timer);
  },[shouldAutoStart]);
  function start(localScan=false) {
    if(!active.current)return null;
    if(blocked.current||active.current.busy)return null;
    const operation={busy:true};
    active.current=operation;
    setLocal(localScan);
    setBusy(true);
    return operation;
  }
  function finish(operation:ScanOperation) {
    operation.busy=false;
    if(current(operation))setBusy(false);
  }
  function clearScan() {
    setText('');setConfigurations([]);setProvider('');setPreview(null);setMessage('');setConflict(false);
  }
  function enterManually() {
    active.current={busy:false};setBusy(false);clearScan();setOptions(false);onEnterManually?.();
  }
  async function scan(initial:boolean) {
    const operation=start(true);
    if(!operation)return;
    clearScan();
    try {
      const recognized=await receiptScanner.scan();
      if(!current(operation))return;
      if(recognized===null){if(initial)onInitialCancel?.();else onEnterManually?.();return;}
      const suggestion=localReceipt(recognized);
      setPreview(suggestion);
      onResult(suggestion);
      setMessage(receiptScanMessage(suggestion,language));
      void loadSettings(operation,recognized);
    }catch(error) {if(current(operation))setMessage(scanFailureMessage(error,'Could not read this receipt. Try again or enter the details manually.'));}
    finally {finish(operation);}
  }
  async function loadSettings(operation:ScanOperation,recognized:string) {
    try {
      const {default:analysis}=await import('../../native/specs/NativeAnalysis');
      if(!current(operation))return;
      const configurations=configurationsFrom(JSON.parse(await analysis.execute('settings','{}')));
      if(current(operation)){
        if(configurations.length)setText(recognized);
        setConfigurations(configurations);
        setProvider(configurations[0]?.provider??'');
      }
    }catch {/* Local suggestions remain available. */}
  }
  function applyReview(result:ReturnType<typeof receiptReview>,local?:ReceiptSuggestion) {
    if(local){
      setPreview(local.amount?local:result.suggestion);
      onResult(local);
    }
    setConflict(result.amountConflict);
    onResult(result.suggestion,false,result.amountConflict);
    setMessage(receiptProviderMessage(result,language));
  }
  async function send(chosen:Configuration,consentOperation:ScanOperation,consentText:string) {
    if(!canSend(consentOperation))return;
    const operation=start();
    if(!operation)return;
    try {
      const {default:analysis}=await import('../../native/specs/NativeAnalysis');
      if(!canSend(operation))return;
      const result=receiptReview(JSON.parse(await analysis.execute('receipt',JSON.stringify({provider:chosen.provider,configurationRevision:chosen.revision,text:consentText,confirmed:true}))));
      if(current(operation))applyReview({...result,deletionRequested:null});
    }catch {if(current(operation))setMessage('AI interpretation was unavailable. Your local suggestions are still here.');}
    finally {if(current(operation))setText('');finish(operation);}
  }
  async function allowedToSend(target:{provider:string;revision:string},consentOperation:ScanOperation) {
    const {default:analysis}=await import('../../native/specs/NativeAnalysis');
    if(!canSend(consentOperation))return false;
    return mayUseAi(createAiConsentStore(mobilePulsePreferences(analysis)),{
      provider:target.provider,revision:target.revision,
      prompt:question=>new Promise<boolean>(resolve=>Alert.alert(question.title,question.message,[{text:question.cancel,style:'cancel',onPress:()=>resolve(false)},{text:question.allow,onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)})),
      labels:{title:translateUi('Allow AI?'),message:aiConsentMessage(target.provider,language),allow:translateUi('Allow'),cancel:translateUi('Cancel')},
    });
  }
  async function improve() {
    const chosen=configurations.find(item=>item.provider===provider);
    const consentOperation=active.current;
    if(!chosen||!consentOperation)return;
    let allowed=false;
    try {allowed=await allowedToSend(chosen,consentOperation);}
    catch {if(current(consentOperation))setMessage('Your AI settings could not be read, so nothing was sent. Check the connection and try again.');return;}
    if(!allowed||!canSend(consentOperation))return;
    void send(chosen,consentOperation,text);
  }
  async function scanWithProvider(chosen:OcrConfiguration,consentOperation:ScanOperation) {
    if(!canSend(consentOperation))return;
    const operation=start();
    if(!operation)return;
    clearScan();
    let submitted=false;
    try {
      const raw=await receiptScanner.scanForCloud();if(!current(operation))return;
      if(raw===null){onEnterManually?.();return;}
      const image=cloudScan(raw);if(!image)throw new Error();
      const suggestion=parseReceipt(image.text);
      const {default:analysis}=await import('../../native/specs/NativeAnalysis');
      if(!canSend(operation))return;
      submitted=true;
      const result=receiptReview(JSON.parse(await analysis.execute('ocr_scan',JSON.stringify({configurationRevision:chosen.revision,...image,confirmed:true}))));
      if(current(operation))applyReview(result,suggestion);
    }catch(error) {if(current(operation))setMessage(providerFailureMessage(error,submitted,chosen.provider));}
    finally {finish(operation);}
  }
  async function confirmProviderScan() {
    const chosen=ocrConfiguration;
    const consentOperation=active.current;
    if(!chosen||!consentOperation)return;
    let allowed=false;
    try {allowed=await allowedToSend(chosen,consentOperation);}
    catch {if(current(consentOperation))setMessage('Your AI settings could not be read, so nothing was sent. Check the connection and try again.');return;}
    if(!allowed||!canSend(consentOperation))return;
    void scanWithProvider(chosen,consentOperation);
  }
  if(preparing)return <><ScanStatus dark={dark} busy={busy||!message} message={message}/>
    {message&&!busy?<><Action dark={dark} label={translateUi("Try again")} variant="primary" disabled={disabled} onPress={()=>{void scan(true);}}/><Action dark={dark} label={translateUi("Enter manually")} onPress={enterManually}/></>:null}
  </>;
  return <View style={{gap:8}}>
    {allowRescan?<Action dark={dark} label={receiptLabel(language,'rescan')} disabled={disabled||busy} onPress={()=>{void scan(false);}}/>:null}
    {preview?<View style={{gap:4,backgroundColor:colors.selection,borderRadius:12,padding:16}}>
      <Copy dark={dark}>{receiptLabel(language,'review')}</Copy>
      <Copy dark={dark}>{[preview.merchant,preview.date,preview.amount,preview.currency].filter(Boolean).join(' · ')}</Copy>
    </View>:null}
    {!inline&&<ScanStatus dark={dark} busy={busy} message={message}/>}
    {message||busy?<Action dark={dark} label={conflict?receiptLabel(language,'verify'):translateUi('Enter manually')} disabled={disabled} onPress={enterManually}/>:null}
    <Action dark={dark} label={translateUi('Receipt options')} variant="disclosure" expanded={options} onPress={()=>setOptions(!options)}/>
    {options?<><ReceiptOcrSettings dark={dark} disabled={disabled||busy} execute={executeOcr} onConfiguration={setOcrConfiguration}/>
    {ocrConfiguration?<Action dark={dark} label={translateUi("Scan with OCR provider")} disabled={disabled||busy} onPress={confirmProviderScan}/>:null}
    {Boolean(text)&&configurations.length>0?<AiControls dark={dark} configurations={configurations} provider={provider} disabled={disabled||busy} onProvider={setProvider} onImprove={improve}/>:null}</>:null}
  </View>;
}
