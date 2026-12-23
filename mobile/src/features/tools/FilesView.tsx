import React,{useEffect,useState} from 'react';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {pulseText} from '../../components/ui/typography';
import {fileCopy} from '../../../../shared/i18n/pulse-files';
import {palette} from '../../components/ui/palette';
import {blocked,ready,stack,choices,ToolSection,useToolsRefresh,type Props} from './ToolControls';
import {Pressable,Text,View} from 'react-native';
import {Action,Card,Copy,DetailModal,Status} from '../finance/FinanceViews';
import {signedAmount} from '../finance/model';
import {type ToolsController,canCommit,previewExpired} from './ToolsController';
import type {FileSnapshot} from './contracts';

type RowsState=ReturnType<ToolsController['rows']['current']>;
type AccountState=ReturnType<ToolsController['accounts']['current']>;
type PreviewProps={showReadyRefresh:boolean;dark:boolean;controller:ToolsController;snapshot:FileSnapshot;rows:RowsState;ready:boolean;draftReady:boolean;operationId():string;onReview():void};

function AccountPicker({dark,accounts,account,setAccount}:{dark:boolean;accounts:AccountState;account:string;setAccount(value:string):void}){
  const {t:translateUi}=useMobileLanguage();

 return <>{accounts.data?.map(value=><Action dark={dark} key={value.id} label={translateUi("Import account: {value1}, {value2}", {value1: String(value.displayName), value2: String(value.currencies.join(', '))})} radio selected={account===value.id} onPress={()=>setAccount(value.id)}/>)}</>;
}

function FileAccounts({dark,controller,accounts,account,setAccount,showReadyRefresh}:{dark:boolean;showReadyRefresh:boolean;controller:ToolsController;accounts:AccountState;account:string;setAccount(value:string):void}){
  const {t:translateUi}=useMobileLanguage();

 return <><Status dark={dark} state={accounts} label={translateUi("import accounts")} showReadyRefresh={showReadyRefresh} onRetry={()=>{void controller.loadAccounts(true);}}/><AccountPicker dark={dark} accounts={accounts} account={account} setAccount={setAccount}/>{accounts.data?.length===0?<Copy dark={dark}>{translateUi("No owner ledger accounts are available. Refresh the owner snapshot before choosing a statement.")}</Copy>:null}</>;
}

function ChooseStatement({dark,controller,accounts,account,snapshot,canUse,operationId}:{dark:boolean;controller:ToolsController;accounts:AccountState;account:string;snapshot:FileSnapshot|null;canUse:boolean;operationId():string}){
  const {t:translateUi}=useMobileLanguage();

 const disabled=!canUse||!accounts.data?.some(value=>value.id===account)||Boolean(snapshot?.previewId&&!(previewExpired(snapshot)&&['ready','error'].includes(snapshot.importState)));
 return <Action dark={dark} variant="primary" label={translateUi("Choose CSV statement")} disabled={disabled} onPress={()=>{void controller.pickImport(operationId(),account);}}/>;
}

const readable=(value:string)=>(value.charAt(0).toUpperCase()+value.slice(1)).replaceAll('_',' ');
function ImportRow({dark,controller,row,disabled}:{dark:boolean;controller:ToolsController;row:NonNullable<RowsState['data']>['items'][number];disabled:boolean}){
 const {language,t}=useMobileLanguage();
 const p=palette(dark);
 const amount=signedAmount(row.amountMinor,row.currency,language);
 const label=t('Select import row {value1} · {value2} · {value3} · {value4} · {value5} · {value6} · {value7} · {value8} · Account {value9}', {
   value1:String(row.rowIndex),value2:row.merchant,value3:amount,value4:row.currency,value5:row.date,
   value6:row.category,value7:row.kind,value8:row.status,value9:row.accountId,
 });
 return <Pressable accessibilityRole="checkbox" accessibilityLabel={label}
   accessibilityState={{checked:row.selected,disabled}} disabled={disabled} onPress={()=>{void controller.selectRow(row.rowId,!row.selected);}}
   android_ripple={{color:p.ripple}} style={{paddingVertical:12,borderBottomWidth:1,borderColor:p.rule,gap:4}}>
   <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'baseline',gap:8}}>
    <Text style={[pulseText.amount,{color:p.ink,flexShrink:1}]}>{row.merchant}</Text>
    <Text style={[pulseText.amount,{color:p.ink,flexShrink:1,textAlign:'right'}]}>{amount}</Text>
   </View>
   <Text style={[pulseText.support,{color:p.muted}]}>{[row.date,row.category,systemMessage(t,readable(row.kind)),systemMessage(t,readable(row.status))].filter(Boolean).join(' · ')}</Text>
   <Text style={[pulseText.support,{color:p.accent}]}>{row.selected?'✓ '+t("Selected"):t("Not selected")}</Text>
 </Pressable>;
}

function ImportRows({dark,controller,rows,draftReady}:{dark:boolean;controller:ToolsController;rows:RowsState;draftReady:boolean}){
 const {t}=useMobileLanguage();
 const data=rows.data;
 if(!data)return null;
 const disabled=!draftReady||!ready(rows.phase);
 return <>
  {data.items.map(row=><ImportRow key={row.rowId} dark={dark} controller={controller} row={row} disabled={disabled}/>)}
  {data.items.length<data.total?<Action dark={dark} label={t("Load more import rows")} disabled={rows.phase==='loading'} onPress={()=>{void controller.loadRows(true);}}/>:null}
 </>;
}

function DuplicateAction({dark,controller,duplicate,decision,draftReady,operationId}:{dark:boolean;controller:ToolsController;duplicate:FileSnapshot['duplicates'][number];decision:'resolve'|'keep_separate';draftReady:boolean;operationId():string}){
 const {t:translateUi}=useMobileLanguage();
 return <Action dark={dark} label={translateUi("{value1} duplicate {value2}", {value1: translateUi(decision==='resolve'?'Resolve':'Keep separate'), value2: String(duplicate.id)})} disabled={!draftReady||duplicate.status!=='open'} onPress={()=>{void controller.duplicate(operationId(),duplicate.id,decision);}}/>;
}

function DuplicateCard({dark,controller,duplicate,draftReady,operationId}:{dark:boolean;controller:ToolsController;duplicate:FileSnapshot['duplicates'][number];draftReady:boolean;operationId():string}){
 const {t:translateUi}=useMobileLanguage();
 return <Card dark={dark}><Copy dark={dark} heading>{translateUi("Duplicate comparison")}</Copy><Copy dark={dark}>{translateUi("Uploaded")} {duplicate.statementTransactionId} {translateUi("↔ Existing")} {duplicate.candidateTransactionId}</Copy><Copy dark={dark}>{translateUi("Score")} {duplicate.score}/100 · {duplicate.status} · {duplicate.reasonCodes.join(', ')}</Copy>{(['resolve','keep_separate'] as const).map(decision=><DuplicateAction key={decision} dark={dark} controller={controller} duplicate={duplicate} decision={decision} draftReady={draftReady} operationId={operationId}/>)}</Card>;
}

function DuplicateCards({dark,controller,snapshot,draftReady,operationId}:{dark:boolean;controller:ToolsController;snapshot:FileSnapshot;draftReady:boolean;operationId():string}){
 return <>{snapshot.duplicates.map(duplicate=><DuplicateCard key={duplicate.id} dark={dark} controller={controller} duplicate={duplicate} draftReady={draftReady} operationId={operationId}/>)}</>;
}

function PreviewExpiry({dark,expiresAt}:{dark:boolean;expiresAt:string}){
 const {t:translateUi,language}=useMobileLanguage();
 return <Text style={[pulseText.support,{color:palette(dark).muted}]}>{translateUi("Expires")} {new Date(expiresAt).toLocaleString(language,{dateStyle:'medium',timeStyle:'short'})}</Text>;
}

function PreviewSummary({dark,controller,snapshot,rows}:Pick<PreviewProps,'dark'|'controller'|'snapshot'|'rows'>){
 const {t:translateUi,language}=useMobileLanguage();
 const destination=controller.previewAccount(),p=palette(dark);
 return <>
  <View style={{borderRadius:20,padding:16,gap:4,backgroundColor:p.selection}}>
    <Text accessibilityRole="header" style={[pulseText.section,{color:p.ink}]}>{translateUi("Import preview")}</Text>
    {destination&&<Text style={[pulseText.body,{color:p.ink}]}>{destination.displayName} · {destination.currencies.join(' / ')}</Text>}
    <Text style={[pulseText.amount,{color:p.accent}]}>{snapshot.selectedRowCount} {translateUi("selected")} · {snapshot.rowCount} {translateUi(snapshot.rowCount===1?'row':'rows')}</Text>
    {snapshot.expiresAt?<PreviewExpiry dark={dark} expiresAt={snapshot.expiresAt}/>:null}
  </View>
  {!destination&&ready(rows.phase)&&ready(controller.accounts.current().phase)?<Copy dark={dark} error>{fileCopy(language,'stale')}</Copy>:null}
 </>;
}

function ImportPreview({showReadyRefresh,dark,controller,snapshot,rows,ready:canUse,draftReady,operationId,onReview}:PreviewProps){
 const {t:translateUi}=useMobileLanguage();
 const destination=controller.previewAccount();
 const tooMany=snapshot.selectedRowCount>500;
 const hasOpenDuplicates=snapshot.duplicates.some(duplicate=>duplicate.status==='open');
 return <>
  <PreviewSummary dark={dark} controller={controller} snapshot={snapshot} rows={rows}/>
  {tooMany?<Copy dark={dark} error>{translateUi("Select no more than 500 rows before committing. Deselect rows in the preview to continue.")}</Copy>:null}
  <Copy dark={dark}>{translateUi("Nothing has been committed yet.")}</Copy>
  {hasOpenDuplicates?<Copy dark={dark}>{translateUi("Review each possible duplicate before importing.")}</Copy>:null}
  <Status dark={dark} state={rows} label={translateUi("import rows")} showReadyRefresh={showReadyRefresh} onRetry={()=>{void controller.loadRows();}}/>
  <ImportRows dark={dark} controller={controller} rows={rows} draftReady={draftReady}/>
  <DuplicateCards dark={dark} controller={controller} snapshot={snapshot} draftReady={draftReady} operationId={operationId}/>
  <Action dark={dark} label={translateUi("Review commit of {value1} selected rows", {value1: String(snapshot.selectedRowCount)})} text={translateUi("Review {value1} selected {value2}", {value1: String(snapshot.selectedRowCount), value2: translateUi(snapshot.selectedRowCount===1?'row':'rows')})} variant="primary" disabled={!canUse||!destination||!canCommit(snapshot)} onPress={onReview}/>
  <Action dark={dark} label={translateUi("Cancel staged import")} disabled={!canUse||!['ready','error'].includes(snapshot.importState)} onPress={()=>{void controller.cancelImport(operationId());}}/>
 </>;
}

function FileReceipts({dark,snapshot}:{dark:boolean;snapshot:FileSnapshot}){
  const {t:translateUi}=useMobileLanguage();

 return <>{snapshot.importReceiptId?<Copy dark={dark}>{translateUi("Last confirmed import receipt")} {snapshot.importReceiptId}.</Copy>:null}{snapshot.exportReceiptId?<Copy dark={dark}>{translateUi("Last confirmed export receipt")} {snapshot.exportReceiptId}{translateUi(". Sharing delivery is not confirmed by this file receipt.")}</Copy>:null}</>;
}

function ExportSection({dark,controller,operationId,canUse}:{dark:boolean;controller:ToolsController;operationId():string;canUse:boolean}){
 const {t,language}=useMobileLanguage();
 const [currency,setCurrency]=useState<string|null>(null);
 const codes=controller.exportCurrencies();
 const disabled=!canUse||(currency!==null&&!codes.includes(currency));
 return <ToolSection dark={dark} title={t("Export ledger")}>
   <Text style={[pulseText.body,{color:palette(dark).ink}]}>{fileCopy(language,'scope')}</Text>
   <View accessibilityRole="radiogroup" style={choices}>
    {[null,...codes].map(code=><Action key={code??'all'} dark={dark} radio label={code??fileCopy(language,'all')}
     selected={currency===code} onPress={()=>setCurrency(code)}/>)}
   </View>
   <Copy dark={dark}>{currency===null?t("Save a CSV of the entire ledger."):fileCopy(language,'filtered')+' · '+currency}</Copy>
   <Action dark={dark} variant="primary" label={t("Save ledger CSV")} disabled={disabled} onPress={()=>{void controller.exportFile(operationId(),false,currency);}}/>
   <Action dark={dark} variant="disclosure" label={t("Save and share ledger CSV")} disabled={disabled} onPress={()=>{void controller.exportFile(operationId(),true,currency);}}/>
 </ToolSection>;
}

function issueMessage({snapshot,importing}:{snapshot:FileSnapshot;importing:boolean}){
 if(!importing)return 'Try saving the ledger CSV again.';
 return snapshot.previewId?'Review the issue below or cancel the staged import to start again.':'Check the file or choose another CSV statement.';
}

function FileIssues({dark,snapshot,importing}:{dark:boolean;snapshot:FileSnapshot;importing:boolean}){
 const {t:translateUi}=useMobileLanguage();
 const state=importing?snapshot.importState:snapshot.exportState;
 const exportFailed=snapshot.exportState==='error';
 // The native snapshot appends an export failure after all import issues.
 const importIssues=exportFailed?snapshot.errors.slice(0,-1):snapshot.errors;
 const exportIssues=exportFailed?snapshot.errors.slice(-1):[];
 const message=issueMessage({snapshot,importing});
 return <>
  {state==='error'?<Copy dark={dark} error>{systemMessage(translateUi,message)}</Copy>:null}
  {(importing?importIssues:exportIssues).map((error,index)=><Copy dark={dark} error key={`${error}-${index}`}>{error}</Copy>)}
 </>;
}

function FileReadback({importing,openReview,...preview}:PreviewProps&{importing:boolean;openReview?:()=>void}){
 const {dark,snapshot}=preview;
 const {t:translateUi,language}=useMobileLanguage();
 const showPreview=importing&&!!snapshot.previewId;
 return <>
  <FileIssues dark={dark} snapshot={snapshot} importing={importing}/>
  {showPreview&&(previewExpired(snapshot)
   ? <Copy dark={dark} error>{translateUi("This preview expired. Select an account and choose the CSV statement again.")}</Copy>
   : <ImportPreview {...preview}/>)}
  <FileReceipts dark={dark} snapshot={snapshot}/>
  {importing&&snapshot.importReceiptId&&openReview?<Action dark={dark} variant="disclosure" label={fileCopy(language,'review')} onPress={openReview}/>:null}
 </>;
}

function CommitModal({dark,controller,snapshot,canUse,confirm,setConfirm,operationId}:{dark:boolean;controller:ToolsController;snapshot:FileSnapshot|null;canUse:boolean;confirm:boolean;setConfirm(value:boolean):void;operationId():string}){
  const {t:translateUi}=useMobileLanguage();

 if(!confirm||!snapshot)return null;
 return <DetailModal dark={dark} title={translateUi("Confirm selected import rows")} onClose={()=>setConfirm(false)}><Copy dark={dark} heading>{controller.previewAccount()?.displayName}</Copy><Copy dark={dark}>{snapshot.selectedRowCount===1?translateUi("Add {value1} selected row to your ledger?", {value1: String(snapshot.selectedRowCount)}):translateUi("Add {value1} selected rows to your ledger?", {value1: String(snapshot.selectedRowCount)})}</Copy><Action dark={dark} label={translateUi("Confirm import commit")} variant="primary" disabled={!canUse||!canCommit(snapshot)} onPress={()=>{setConfirm(false);void controller.commitImport(operationId(),snapshot);}}/><Action dark={dark} label={translateUi("Back to import review")} onPress={()=>setConfirm(false)}/></DetailModal>;
}

function usePreviewExpiry(snapshot:FileSnapshot|null){
 const expiresAt=snapshot?.expiresAt;
 const [,refreshExpiry]=useState(0);
 useEffect(()=>{
  if(!expiresAt)return;
  const remaining=Date.parse(expiresAt)-Date.now();
  if(!Number.isFinite(remaining))return;
  const timer=setTimeout(()=>refreshExpiry(value=>value+1),Math.max(0,remaining));
  return ()=>clearTimeout(timer);
 },[expiresAt]);
 return snapshot?previewExpired(snapshot):false;
}

function useConfirmGuard(snapshot:FileSnapshot|null,controller:ToolsController,setConfirm:(value:boolean)=>void){
 const expired=usePreviewExpiry(snapshot);
 const destination=controller.previewAccount();
 useEffect(()=>setConfirm(false),[expired,destination?.id,snapshot?.previewId,snapshot?.revision,snapshot?.selectedRowCount]);
}

function ImportExportToggle({dark,importing,onImport,onExport}:{dark:boolean;importing:boolean;onImport():void;onExport():void}){
 const {t:translateUi}=useMobileLanguage();
 return <View accessibilityRole="radiogroup" style={choices}>
  <Action dark={dark} label={translateUi("Import")} radio selected={importing} onPress={onImport}/>
  <Action dark={dark} label={translateUi("Export")} radio selected={!importing} onPress={onExport}/>
 </View>;
}

function ImportSection({dark,showReadyRefresh,controller,accounts,account,setAccount,snapshot,canUse,operationId}:{dark:boolean;showReadyRefresh:boolean;controller:ToolsController;accounts:AccountState;account:string;setAccount(value:string):void;snapshot:FileSnapshot|null;canUse:boolean;operationId():string}){
 const {t:translateUi}=useMobileLanguage();
 return <ToolSection dark={dark} title={translateUi("Import statement")}>
  <Copy dark={dark}>{translateUi("Choose a UTF-8 CSV up to 10 MiB. You’ll review the rows before importing.")}</Copy>
  <FileAccounts showReadyRefresh={showReadyRefresh} dark={dark} controller={controller} accounts={accounts} account={account} setAccount={setAccount}/>
  <ChooseStatement dark={dark} controller={controller} accounts={accounts} account={account} snapshot={snapshot} canUse={canUse} operationId={operationId}/>
 </ToolSection>;
}

export function FilesView({dark,controller,operationId,onReview}:Props&{onReview?():void}){
 const {t:translateUi}=useMobileLanguage();
 const state=controller.files.current(),snapshot=state.data;
 const rows=controller.rows.current(),accounts=controller.accounts.current();
 const [account,setAccount]=useState(''),[confirm,setConfirm]=useState(false);
 const canUse=ready(state.phase)&&!blocked(controller);
 const draftReady=canUse&&snapshot?.importState==='ready';
 const [importing,setImporting]=useState(true);
 const showReadyRefresh=!useToolsRefresh(controller,confirm,()=>Promise.all([controller.loadFiles(true),controller.loadAccounts(true)]));
 useConfirmGuard(snapshot,controller,setConfirm);
 return <View style={stack}>
  <ImportExportToggle dark={dark} importing={importing} onImport={()=>setImporting(true)} onExport={()=>{setConfirm(false);setImporting(false);}}/>
  {snapshot?<FileReadback openReview={onReview} showReadyRefresh={showReadyRefresh} dark={dark} controller={controller} snapshot={snapshot} rows={rows} ready={canUse} draftReady={draftReady} operationId={operationId} onReview={()=>setConfirm(true)} importing={importing}/>:null}
  {importing?<ImportSection showReadyRefresh={showReadyRefresh} dark={dark} controller={controller} accounts={accounts} account={account} setAccount={setAccount} snapshot={snapshot} canUse={canUse} operationId={operationId}/>:<ExportSection dark={dark} controller={controller} operationId={operationId} canUse={canUse}/>}
  <Status dark={dark} state={state} label={translateUi("documents")} showReadyRefresh={showReadyRefresh} onRetry={()=>{void controller.loadFiles(true);}}/>

  <CommitModal dark={dark} controller={controller} snapshot={snapshot} canUse={canUse&&!!controller.previewAccount()} confirm={confirm} setConfirm={setConfirm} operationId={operationId}/>
 </View>;
}
