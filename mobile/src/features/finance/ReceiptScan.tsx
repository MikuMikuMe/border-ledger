import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Alert,NativeModules,View} from 'react-native';
import {parseReceipt,receiptImageConsentMessage,receiptProviderMessage,receiptScanMessage,type ReceiptSuggestion} from '../../../../src/domain/receipt';
import {Action,Copy} from './FinanceViews';
import {ReceiptOcrSettings,type OcrConfiguration} from './ReceiptOcrSettings';

type Configuration={provider:string;model:string;revision:string};
type Props={dark:boolean;disabled:boolean;preparing?:boolean;allowRescan?:boolean;onBusy(value:boolean):void;onResult(value:ReceiptSuggestion,clearMissingDate?:boolean,clearMissingAmount?:boolean):void;onInitialCancel?():void;onEnterManually?():void};
type ScanOperation={busy:boolean};
const supportedProviders=new Set(['openai','anthropic','deepseek']);
function AiControls({dark,configurations,provider,disabled,onProvider,onImprove}:{dark:boolean;configurations:Configuration[];provider:string;disabled:boolean;onProvider(value:string):void;onImprove():void}) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("AI provider")}</Copy>{configurations.map(item=><Action key={item.provider} dark={dark} label={`${item.provider} · ${item.model}`} radio selected={provider===item.provider} disabled={disabled} onPress={()=>onProvider(item.provider)}/>)}<Action dark={dark} label={translateUi("Improve with AI")} disabled={disabled} onPress={onImprove}/></>;
}
function validText(value:unknown):value is string {return typeof value==='string' && !!value.trim();}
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
function ScanStatus({dark,busy,message}:{dark:boolean;busy:boolean;message:string}) {
  const {t:translateUi}=useMobileLanguage();
return <>{busy?<Copy dark={dark}>{translateUi("Reading receipt…")}</Copy>:null}{!busy&&message?<View accessibilityLiveRegion="polite"><Copy dark={dark}>{systemMessage(translateUi,message)}</Copy></View>:null}</>;}
async function executeOcr(action:string,body:string) {const {default:analysis}=await import('../../native/specs/NativeAnalysis');return analysis.execute(action,body);}
function cloudScan(value:unknown):{text:string;image:string;contentType:string}|null {
  if(typeof value!=='string')return null;
  try {const item=JSON.parse(value) as Record<string,unknown>;return typeof item.text==='string' && typeof item.image==='string' && typeof item.contentType==='string'?{text:item.text,image:item.image,contentType:item.contentType}:null;}catch{return null;}
}
export function ReceiptScan({dark,disabled,preparing=false,allowRescan=false,onBusy,onResult,onInitialCancel,onEnterManually}:Props) {
  const {t:translateUi,language}=useMobileLanguage();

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
  const shouldAutoStart=preparing&&!disabled;
  useEffect(()=>{
    if(!shouldAutoStart||autoStarted.current)return;
    const timer=setTimeout(()=>{autoStarted.current=true;void scan(true);},0);
    return()=>clearTimeout(timer);
  },[shouldAutoStart]);
  function start() {
    if(!active.current)return null;
    if(blocked.current||active.current.busy)return null;
    const operation={busy:true};
    active.current=operation;
    setBusy(true);
    return operation;
  }
  function finish(operation:ScanOperation) {
    operation.busy=false;
    if(current(operation))setBusy(false);
  }
  async function scan(initial:boolean) {
    const operation=start();
    if(!operation)return;
    try {
      const recognized:unknown=await NativeModules.NativeReceiptScanner.scan();
      if(!current(operation))return;
      if(recognized===null){if(initial)onInitialCancel?.();return;}
      if(!validText(recognized))throw new Error();
      const suggestion=parseReceipt(recognized);
      setText(recognized);
      setConfigurations([]);
      setProvider('');
      onResult(suggestion);
      setMessage(receiptScanMessage(suggestion,language));
      void loadSettings(operation);
    }catch {if(current(operation))setMessage('Could not read this receipt. Try again or enter the details manually.');}
    finally {finish(operation);}
  }
  async function loadSettings(operation:ScanOperation) {
    try {
      const {default:analysis}=await import('../../native/specs/NativeAnalysis');
      if(!current(operation))return;
      const configurations=configurationsFrom(JSON.parse(await analysis.execute('settings','{}')));
      if(current(operation)){
        setConfigurations(configurations);
        setProvider(configurations[0]?.provider??'');
      }
    }catch {/* Local suggestions remain available. */}
  }
  async function send(chosen:Configuration,consentOperation:ScanOperation,consentText:string) {
    if(!canSend(consentOperation))return;
    const operation=start();
    if(!operation)return;
    try {
      const {default:analysis}=await import('../../native/specs/NativeAnalysis');
      if(!canSend(operation))return;
      const result=JSON.parse(await analysis.execute('receipt',JSON.stringify({provider:chosen.provider,configurationRevision:chosen.revision,text:consentText,confirmed:true}))) as {suggestion:ReceiptSuggestion;amountConflict:boolean};
      if(current(operation)){
        onResult(result.suggestion,false,result.amountConflict);
        setMessage(receiptProviderMessage({...result,deletionRequested:null},language));
      }
    }catch {if(current(operation))setMessage('AI interpretation was unavailable. Your local suggestions are still here.');}
    finally {if(current(operation))setText('');finish(operation);}
  }
  function improve() {
    const chosen=configurations.find(item=>item.provider===provider);
    const consentOperation=active.current;
    if(!chosen||!consentOperation)return;
    Alert.alert(translateUi('Send receipt text?'),translateUi('Send recognized text and your active category names to {value1} ({value2})? The text may contain sensitive information.', {value1: chosen.provider, value2: chosen.model}),[{text:translateUi('Cancel'),style:'cancel'},{text:translateUi('Send'),onPress:()=>void send(chosen,consentOperation,text)}]);
  }
  async function scanWithProvider(chosen:OcrConfiguration,consentOperation:ScanOperation) {
    if(!canSend(consentOperation))return;
    const operation=start();
    if(!operation)return;
    setMessage('');
    let submitted=false;
    try {
      const raw:unknown=await NativeModules.NativeReceiptScanner.scanForCloud();if(!current(operation) || raw===null)return;
      const image=cloudScan(raw);if(!image)throw new Error();
      setText(image.text);onResult(parseReceipt(image.text));
      const {default:analysis}=await import('../../native/specs/NativeAnalysis');
      if(!canSend(operation))return;
      submitted=true;
      const result=JSON.parse(await analysis.execute('ocr_scan',JSON.stringify({configurationRevision:chosen.revision,...image,confirmed:true}))) as {suggestion:ReceiptSuggestion;deletionRequested:boolean|null;amountConflict:boolean};
      if(current(operation)){onResult(result.suggestion,false,result.amountConflict);setMessage(receiptProviderMessage(result,language));}
    }catch {if(current(operation))setMessage(!submitted?'Could not read the image. Try a receipt photo under 3.75 MB.':chosen.provider==='azure'?'Microsoft analysis was unavailable. Microsoft may retain the image and result for up to 24 hours.':'Provider analysis was unavailable. You can use local scanning or enter the details manually.');}
    finally {finish(operation);}
  }
  function confirmProviderScan() {
    const chosen=ocrConfiguration;
    const consentOperation=active.current;
    if(!chosen||!consentOperation)return;
    Alert.alert(translateUi('Send receipt image?'),receiptImageConsentMessage(chosen,language),[{text:translateUi('Cancel'),style:'cancel'},{text:translateUi('Continue'),onPress:()=>void scanWithProvider(chosen,consentOperation)}]);
  }
  if(preparing)return <><ScanStatus dark={dark} busy={busy||!message} message={message}/>
    {message&&!busy?<><Action dark={dark} label={translateUi("Try again")} variant="primary" disabled={disabled} onPress={()=>{void scan(true);}}/><Action dark={dark} label={translateUi("Enter manually")} onPress={()=>{setMessage('');onEnterManually?.();}}/></>:null}
  </>;
  return <View style={{gap:8}}>
    {allowRescan?<Action dark={dark} label={translateUi("Scan again")} disabled={disabled||busy} onPress={()=>{void scan(false);}}/>:null}
    <ScanStatus dark={dark} busy={busy} message={message}/>
    <ReceiptOcrSettings dark={dark} disabled={disabled||busy} execute={executeOcr} onConfiguration={setOcrConfiguration}/>
    {ocrConfiguration?<Action dark={dark} label={translateUi("Scan with OCR provider")} disabled={disabled||busy} onPress={confirmProviderScan}/>:null}
    {Boolean(text)&&configurations.length>0?<AiControls dark={dark} configurations={configurations} provider={provider} disabled={disabled||busy} onProvider={setProvider} onImprove={improve}/>:null}
  </View>;
}
