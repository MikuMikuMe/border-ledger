import { systemMessage } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import {receiptItemsLabel} from '../../shared/i18n/receipt-items';
import type {ReceiptReading,ReadItem} from '../../shared/receipt-items';
import {useEffect,useRef,useState} from 'react';
import type {LedgerApi} from '../domain/api';
import {ScanLine} from 'lucide-react';
import {receiptLabel} from '../../shared/i18n/receipt';
import {localReceipt,receiptReview} from '../domain/receipt-review';
import './receipt-scan.css';
import {receiptProviderMessage,receiptScanMessage,type ReceiptSuggestion} from '../domain/receipt';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import languageUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';
import {ReceiptOcrSettings,type OcrConfiguration} from './ReceiptOcrSettings';
import {webPulsePreferences} from '../pulse-preferences';
import {createAiConsentStore,aiConsentMessage} from '../../shared/ai-consent';
import {mayUseAi} from '../../shared/ai-consent-ui';

type Configuration={provider:string;model:string;revision:string};
type Language=ReturnType<typeof useWebLanguage>['language'];
type Translate=ReturnType<typeof useWebLanguage>['t'];
type Props={api:LedgerApi;disabled:boolean;onBegin():void;onBusy(value:boolean):void;onResult(value:ReceiptSuggestion,clearMissingDate?:boolean,clearMissingAmount?:boolean,reading?:ReceiptReading):void;onItems?(reading:ReceiptReading):void};
async function recognize(file:File,signal:AbortSignal) {
  const {createWorker}=await import('tesseract.js');
  signal.throwIfAborted();
  const langPath=new URL('.',new URL(languageUrl,window.location.href)).href;
  let failInitialization:(error:unknown)=>void=()=>{};
  const failure=new Promise<never>((_,reject)=>{failInitialization=reject;});
  const worker=await Promise.race([createWorker('eng',1,{workerPath:workerUrl,corePath:coreUrl,langPath,workerBlobURL:false,cacheMethod:'none',errorHandler:failInitialization}),failure]);
  const stop=()=>{void worker.terminate();failInitialization(new Error('Scan cancelled'));};
  if(signal.aborted){await worker.terminate();signal.throwIfAborted();}
  signal.addEventListener('abort',stop,{once:true});
  try {
    signal.throwIfAborted();
    return (await Promise.race([worker.recognize(file),failure])).data.text;
  } finally {
    signal.removeEventListener('abort',stop);
    if(!signal.aborted)await worker.terminate();
  }
}
function AiControls({configurations,provider,disabled,onProvider,onImprove}:{configurations:Configuration[];provider:string;disabled:boolean;onProvider(value:string):void;onImprove():void}) {
  const { t } = useWebLanguage();
  return <><label>{t("AI provider")}<select value={provider} onChange={event=>onProvider(event.target.value)} disabled={disabled}>{configurations.map(item=><option key={item.provider} value={item.provider}>{item.provider} · {item.model}</option>)}</select></label><button type="button" className="outline-button" disabled={disabled} onClick={onImprove}>{t("Improve with AI")}</button></>;
}
function validConfiguration(value:unknown):value is Configuration {
  if(!value || typeof value!=='object')return false;
  const item=value as Record<string,unknown>;
  if(typeof item.provider!=='string' || !['openai','anthropic','deepseek'].includes(item.provider))return false;
  return [item.model,item.revision].every(field=>typeof field==='string' && field.length>0);
}
function validConfigurations(value:unknown):Configuration[] {
  if(!value || typeof value!=='object')return [];
  if(!('configurations' in value))return [];
  return Array.isArray(value.configurations)?value.configurations.filter(validConfiguration):[];
}
function validImage(file:File) {return file.type.startsWith('image/') && file.size<=10*1024*1024;}
type ConsentInfo={api:Props['api'];language:Language;t:Translate};
function consentRequest({api,language,t}:ConsentInfo,target:{provider:string;revision:string}) {
  return {
    provider:target.provider,
    revision:target.revision,
    prompt:async (question:{title:string;message:string})=>window.confirm(`${question.title}\n\n${question.message}`),
    labels:{title:t('Allow AI?'),message:aiConsentMessage(target.provider,language),allow:t('Allow'),cancel:t('Cancel')},
  };
}
async function confirmedProvider({api,language,t}:ConsentInfo,configurations:Configuration[],provider:string,text:string) {
  const chosen=configurations.find(item=>item.provider===provider);
  if(!chosen || !text)return null;
  const allowed=await mayUseAi(createAiConsentStore(webPulsePreferences(api)),consentRequest({api,language,t},chosen));
  return allowed?chosen:null;
}
async function allowedToSend(info:ConsentInfo,chosen:{provider:string;revision:string}) {
  return mayUseAi(createAiConsentStore(webPulsePreferences(info.api)),consentRequest(info,chosen));
}
function ScanPicker({disabled,again,onSelect,onCancel}:{disabled:boolean;again:boolean;onSelect(file:File):void;onCancel():void}) {
  const { t,language } = useWebLanguage();
  const picker=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const input=picker.current;
    input?.addEventListener('cancel',onCancel);
    return ()=>input?.removeEventListener('cancel',onCancel);
  },[onCancel]);
  return <label className="receipt-picker">
    <ScanLine size={22} aria-hidden="true"/>{again?receiptLabel(language,'rescan'):t("Scan receipt image")}
    <input ref={picker} type="file" accept="image/*" disabled={disabled} onChange={event=>{
      const file=event.target.files?.[0];event.target.value='';if(file)onSelect(file);else onCancel();
    }}/>
  </label>;
}
type ScanMessage = string | Parameters<typeof receiptProviderMessage>[0];
function ScanStatus({busy,message}:{busy:boolean;message:ScanMessage}) {
  const { t, language } = useWebLanguage();
  const status = typeof message === 'string' ? systemMessage(t, message) : receiptProviderMessage(message, language);
  return <>{busy?<p role="status">{t("Reading receipt…")}</p>:null}{status?<p role="status">{status}</p>:null}</>;
}
function hasAiOptions(text:string,configurations:Configuration[]) {return !!text && configurations.length>0;}
function imageBase64(file:File):Promise<string> {
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error());reader.onload=()=>{const value=reader.result;if(typeof value!=='string' || !value.includes(','))reject(new Error());else resolve(value.slice(value.indexOf(',')+1));};reader.readAsDataURL(file);});
}
function previewText(preview:ReceiptSuggestion) {
  return [preview.merchant,preview.date,preview.amount,preview.currency].filter(Boolean).join(' · ');
}
function isAnalyzableImage(file:File) {
  return ['image/jpeg','image/png'].includes(file.type) && file.size<=Math.floor(5*1024*1024*3/4);
}
function providerFailureMessage(provider:string) {
  return provider==='azure'
    ? 'Microsoft analysis was unavailable. Microsoft may retain the image and result for up to 24 hours.'
    : 'Provider analysis was unavailable. Your local suggestions are still here.';
}
const AI_SETTINGS_ERROR='Your AI settings could not be read, so nothing was sent. Check the connection and try again.';
export function ReceiptScan({api,disabled,onBegin,onBusy,onResult,onItems}:Props) {
  const { t, language } = useWebLanguage();
  const [text,setText]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState<ScanMessage>('');
  const [configurations,setConfigurations]=useState<Configuration[]>([]),[provider,setProvider]=useState('');
  const [ocrConfiguration,setOcrConfiguration]=useState<OcrConfiguration|null>(null);
  const [reading,setReading]=useState<ReceiptReading|null>(null);
  const image=useRef<File|null>(null);
  const ocrConfigurationRef=useRef<OcrConfiguration|null>(null);
  const active=useRef(0),recognition=useRef<AbortController|null>(null);
  const [preview,setPreview]=useState<ReceiptSuggestion|null>(null);
  const form=useRef<HTMLDivElement>(null);
  const conflict=typeof message!=='string' && message.amountConflict;
  function clearScan() {
    active.current++;recognition.current?.abort();recognition.current=null;image.current=null;
    setText('');setPreview(null);setReading(null);setConfigurations([]);setMessage('');setBusy(false);
  }
  function acceptReading(value:ReceiptReading|undefined) {
    if(value){setReading(value);onItems?.(value);}
  }
  function enterManually() {
    clearScan();
    form.current?.closest('form')?.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.focus();
  }
  useEffect(()=>{onBusy(busy);},[busy]);
  useEffect(()=>()=>{active.current++;recognition.current?.abort();image.current=null;onBusy(false);},[]);
  async function scan(file:File) {
    clearScan();
    const token=active.current;
    if(!validImage(file)){setMessage('Choose an image smaller than 10 MB.');return;}
    const configuration=ocrConfigurationRef.current;
    const controller=new AbortController();recognition.current=controller;
    setBusy(true);onBegin();
    try {
      const recognized=await recognize(file,controller.signal);
      if(token!==active.current)return;
      const suggestion=localReceipt(recognized);
      image.current=configuration && configuration.revision===ocrConfigurationRef.current?.revision?file:null;
      setPreview(suggestion);setText(recognized);onResult(suggestion);setMessage(receiptScanMessage(suggestion,language));
      void loadSettings(token);
    } catch {if(token===active.current)setMessage('Could not read this receipt. Try another image or enter the details manually.');}
    finally {if(token===active.current){recognition.current=null;setBusy(false);}}
  }
  async function loadSettings(token:number) {
    let options:Configuration[]=[];
    try {options=validConfigurations(await api<unknown>('/api/analysis'));}catch {/* Local suggestions remain available. */}
    if(token!==active.current)return;
    setConfigurations(options);setProvider(options[0]?.provider??'');
    if(!image.current && !options.length)setText('');
  }
  async function improve() {
    let chosen:Configuration|null=null;
    try {chosen=await confirmedProvider({api,language,t},configurations,provider,text);}
    catch {setMessage(AI_SETTINGS_ERROR);return;}
    if(!chosen)return;
    const token=++active.current;setBusy(true);setMessage('');
    try {const result=receiptReview(await api<{suggestion:ReceiptSuggestion;amountConflict:boolean;receipt?:ReceiptReading}>('/api/analysis/receipt',{method:'POST',body:JSON.stringify({provider:chosen.provider,configurationRevision:chosen.revision,text,confirmed:true,items:true})}));if(token===active.current){acceptReading(result.receipt);onResult(result.suggestion,false,result.amountConflict,result.receipt);setMessage({amountConflict:result.amountConflict,deletionRequested:null});}}
    catch {if(token===active.current)setMessage('AI interpretation was unavailable. Your local suggestions are still here.');}
    finally {if(token===active.current){setConfigurations([]);if(!image.current)setText('');setBusy(false);}}
  }
  async function analyzeImage() {
    const chosen=ocrConfiguration,file=image.current;if(!chosen || !file)return;
    if(!isAnalyzableImage(file)){setMessage('Choose a JPEG or PNG under 3.75 MB for provider analysis.');return;}
    let allowed=false;
    try {allowed=await allowedToSend({api,language,t},chosen);}
    catch {setMessage(AI_SETTINGS_ERROR);return;}
    if(!allowed)return;
    const token=++active.current;setBusy(true);setMessage('');
    try {
      const encoded=await imageBase64(file);if(token!==active.current)return;
      const result=receiptReview(await api<{suggestion:ReceiptSuggestion;deletionRequested:boolean|null;amountConflict:boolean;receipt?:ReceiptReading}>('/api/analysis/ocr/scan',{method:'POST',body:JSON.stringify({configurationRevision:chosen.revision,image:encoded,contentType:file.type,text,confirmed:true,items:true})}));
      if(token===active.current){acceptReading(result.receipt);onResult(result.suggestion,false,result.amountConflict,result.receipt);setMessage({amountConflict:result.amountConflict,deletionRequested:result.deletionRequested});}
    } catch {if(token===active.current)setMessage(providerFailureMessage(chosen.provider));}
    finally {if(token===active.current){image.current=null;if(!configurations.length)setText('');setBusy(false);}}
  }
  function updateOcrConfiguration(value:OcrConfiguration|null) {
    if(ocrConfigurationRef.current?.revision!==value?.revision){
      image.current=null;
      if(!configurations.length)setText('');
    }
    ocrConfigurationRef.current=value;setOcrConfiguration(value);
  }
  return <div className="receipt-scan" data-conflict={conflict||undefined} ref={form}>
    <ScanPicker disabled={disabled||busy} again={!!preview} onSelect={file=>{void scan(file);}} onCancel={enterManually}/>
    <ScanPreview preview={preview} reading={reading} language={language}/>
    <ScanStatus busy={busy} message={message}/>
    <ScanManualAction disabled={disabled} conflict={conflict} busy={busy} message={message} language={language} onManual={enterManually}/>
    <ReceiptOcrSettings api={api} disabled={disabled||busy} onConfiguration={updateOcrConfiguration}/>
    {image.current && ocrConfiguration?<button type="button" disabled={disabled||busy} onClick={()=>{void analyzeImage();}}>{t("Analyze receipt image")}</button>:null}
    {hasAiOptions(text,configurations)?<AiControls configurations={configurations} provider={provider} disabled={disabled||busy} onProvider={setProvider} onImprove={()=>{void improve();}}/>:null}
  </div>;
}
function previewItems(reading:ReceiptReading|null):ReadItem[] {
  if(!reading)return [];
  return reading.items;
}
function ScanPreview({preview,reading,language}:{preview:ReceiptSuggestion|null;reading:ReceiptReading|null;language:Language}) {
  const items=previewItems(reading);
  if(!preview && items.length===0)return null;
  return <>
    {preview?<p className="receipt-preview"><strong>{receiptLabel(language,'review')}</strong> {previewText(preview)}</p>:null}
    {items.length>0?<ReceiptItemsList items={items} language={language}/>:null}
  </>;
}
function ScanManualAction({disabled,conflict,busy,message,language,onManual}:{disabled:boolean;conflict:boolean;busy:boolean;message:ScanMessage;language:Language;onManual():void}) {
  const { t } = useWebLanguage();
  if(busy || Boolean(message))return <button type="button" className="receipt-manual" disabled={disabled} onClick={onManual}>
    {conflict?receiptLabel(language,'verify'):t('Enter manually')}
  </button>;
  return <p>{t('For a clearer scan, keep the receipt flat, in focus, and evenly lit.')}</p>;
}
function ReceiptItemsList({items,language}:{items:ReadItem[];language:ReturnType<typeof useWebLanguage>['language']}) {
  return <div className="receipt-items-list">
    <h3>{receiptItemsLabel(language,'Items')}</h3>
    <ul>
      {items.map((item,index)=><li key={index}>
        <span className="receipt-item-name">{item.name}</span>
        {!item.sure?<span className="receipt-item-notsure"> · {receiptItemsLabel(language,'Not sure')}</span>:null}
        {item.printed!==item.name?<span className="receipt-item-printed"> · {receiptItemsLabel(language,'Printed as')} {item.printed}</span>:null}
        {item.quantity!==null?<span className="receipt-item-quantity"> · {item.quantity} {item.unit??''}</span>:null}
        <span className="receipt-item-amount">{item.amount??receiptItemsLabel(language,'No amount printed')}</span>
      </li>)}
    </ul>
  </div>;
}
