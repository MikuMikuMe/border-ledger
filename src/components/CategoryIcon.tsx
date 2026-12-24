import {iconCopy} from '../../shared/icon-copy';
import {useWebLanguage} from '../i18n/web-language';
import {useLayoutEffect,useReducer,useState,useRef,type KeyboardEvent} from 'react';
import {type IconCategory,resolveIcon} from '../../shared/category-symbols';
import {iconSections,iconSelection,saveChoice,type IconEditorProps} from '../../shared/icon-chooser';
import {IconGeneration,assetRequest} from '../../shared/icon-generation';
import {maskUri,validAlpha} from '../../shared/icon-png';
import {panelLines,panelActions,technicalLines} from '../../shared/icon-panel';
import {ledgerSession} from '../domain/api';
import {getSymbol} from '../../shared/category-symbols';
import {dark,light,icon} from '../../shared/ui/pulse';
import {Search} from 'lucide-react';
import {webPulsePreferences} from '../pulse-preferences';
import {createAiConsentStore,aiConsentMessage} from '../../shared/ai-consent';
import {openAiConfigurationRevision} from './PurchaseDescription';
import {PulseSheet} from './PulseControls';
import './category-icon.css';

function Glyph({path}:{path:string}){
  return <svg aria-hidden="true" focusable="false" width={icon.size} height={icon.size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth={icon.stroke} strokeLinecap="round" strokeLinejoin="round">
    <path d={path}/>
  </svg>;
}
export function CategoryTile({category,parent}:{category:IconCategory;parent?:IconCategory}){
  const {symbol,initial,key}=resolveIcon(category,parent);
  const request=assetRequest(category);
  const fallback=symbol?<Glyph path={symbol.path}/>:initial;
  return <span className="category-tile" data-icon={key} aria-hidden="true">
    {request?<SavedMask key={request.readAsset} body={JSON.stringify(request)} fallback={fallback}/>:fallback}
  </span>;
}

function SavedMask({body,fallback}:{body:string;fallback:React.ReactNode}){
  const [draft,setDraft]=useState('');
  useLayoutEffect(()=>{
    const controller=new AbortController();
    const api=ledgerSession.bind();
    void api<{draft:string}>('/api/categories/icon',{method:'POST',body,signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted&&validAlpha(data.draft))setDraft(data.draft);}).catch(()=>{});
    return ()=>controller.abort();
  },[body]);
  return draft?<Mask draft={draft} side={icon.size}/>:<>{fallback}</>;
}

function Mask({draft,side}:{draft:string;side:number}){
  return <span aria-hidden="true" className="category-icon-mask" style={{width:side,height:side,maskImage:'url('+maskUri(draft)+')'}}/>;
}

export function CategoryIcon(props:IconEditorProps){
  const text=iconCopy(useWebLanguage().language);
  const [open,setOpen]=useState(false);
  if(!props.category.categoryId)return <CategoryTile {...props}/>;
  return <>
    <button className="category-icon-trigger" type="button" aria-label={text('Change category icon')} aria-haspopup="dialog"
      disabled={props.disabled} onClick={()=>setOpen(true)}><CategoryTile {...props}/></button>
    {open&&<Chooser key={JSON.stringify([props.category.categoryId,props.category.icon?.revision,props.category.name])} {...props} close={()=>setOpen(false)}/>}
  </>;
}

function preventDraftSubmit(event:KeyboardEvent){
  if(event.key==='Enter'&&event.target instanceof HTMLInputElement)event.preventDefault();
}

function ChooserActions({editor,busy,back}:{editor:IconGeneration;busy:boolean;back():void}){
  const text=iconCopy(useWebLanguage().language);
  return <div className="category-icon-header">
    <button type="button" className="category-icon-back" aria-label={text('Back')} disabled={busy||editor.saving} onClick={back}>
      <span aria-hidden="true">{'←'}</span><span className="category-icon-back-label">{text('Back')}</span>
    </button>
    <h2 className="pulse-section">{text('Category icon')}</h2>
  </div>;
}

function ChooserConfirm({editor,busy,changed,error,confirm}:{editor:IconGeneration;busy:boolean;changed:boolean;error:boolean;confirm():void}){
  const text=iconCopy(useWebLanguage().language);
  if(editor.active)return null;
  return <div className="category-icon-footer">
    <button type="button" className="category-icon-done primary-button" disabled={!changed||busy||error} onClick={confirm}>{text(busy?'Saving…':'Done')}</button>
  </div>;
}

function createIconEditor(props:IconEditorProps&{close():void},setChoice:(key:string|null)=>void,notify:()=>void,labels:{title:string;message:string;allow:string;cancel:string}){
  const api=ledgerSession.bind(),preferences=webPulsePreferences(api);
  return new IconGeneration({...props,setChoice,notify,
    send:(body,signal)=>api('/api/analysis/pulse',{method:'POST',body:JSON.stringify(body),signal}),
    consent:{store:createAiConsentStore(preferences),
      read:()=>preferences.read(),
      revision:()=>openAiConfigurationRevision(api),
      prompt:async question=>window.confirm(`${question.title}\n\n${question.message}`),labels}});
}

function ChooserBody({props,editor,busy,error,selection,setChoice,query,setQuery}:{
  props:IconEditorProps;editor:IconGeneration;busy:boolean;error:boolean;
  selection:ReturnType<typeof iconSelection>;setChoice(key:string|null):void;query:string;setQuery(value:string):void;
}){
  const previewCategory=editor.active?props.category:selection.preview;
  return <>
    <Preview {...props} category={previewCategory} current={editor.stage==='result'}/>
    {editor.active?<IconPanel {...{editor,busy}}/>:<Catalog {...{category:props.category,editor,busy,error,selection,setChoice,query,setQuery}}/>}
  </>;
}

function Chooser(props:IconEditorProps&{close():void}){
  const {t,language}=useWebLanguage();
  const text=iconCopy(language);
  const {category,parent,close}=props;
  const [query,setQuery]=useState(''),[choice,setChoice]=useState<string|null>();
  const [busy,setBusy]=useState(false),[error,setError]=useState(false),pending=useRef(false);
  const [,notify]=useReducer(n=>n+1,0);
  const labels={title:t('Allow AI?'),message:aiConsentMessage('openai',language),allow:t('Allow'),cancel:t('Cancel')};
  const [editor]=useState(()=>createIconEditor(props,setChoice,notify,labels));
  useLayoutEffect(()=>()=>editor.dispose(),[editor]);
  const selection=iconSelection(category,parent,choice);
  async function confirm(){
    if(pending.current||choice===undefined)return;
    pending.current=true;setBusy(true);
    try{await saveChoice(props,choice);close();}
    catch{setError(true);}
    finally{pending.current=false;setBusy(false);}
  }
  const back=()=>{if(!busy&&!editor.saving)editor.active?editor.keep():close();};
  return <PulseSheet customHeader label={text('Category icon')} onClose={back}>
    <div className="category-chooser" onKeyDown={preventDraftSubmit}>
      <ChooserActions editor={editor} busy={busy} back={back}/>
      <ChooserBody props={props} editor={editor} busy={busy} error={error} selection={selection} setChoice={setChoice} query={query} setQuery={setQuery}/>
      <ChooserConfirm editor={editor} busy={busy} changed={selection.changed} error={error} confirm={confirm}/>
    </div>
  </PulseSheet>;
}

function Catalog({category,editor,busy,error,selection,setChoice,query,setQuery}:{
  category:IconCategory;editor:IconGeneration;busy:boolean;error:boolean;selection:ReturnType<typeof iconSelection>;
  setChoice(key:string|null):void;query:string;setQuery(value:string):void;
}){
  const text=iconCopy(useWebLanguage().language);
  const {preview,current,canReset}=selection;
  const {groups,suggested,everyday}=iconSections(category.name,query);
  const options={busy,setChoice,selected:preview.icon?.choice==='custom'?'custom':current.key};
  return <>
      <CheckedLabel current={current} custom={options.selected==='custom'} suggested={suggested.length>0}/>
      <IconOptions items={suggested} {...options}/>
      {error&&<p role="alert">{text('Could not save. Go back and refresh categories.')}</p>}
      <div className="category-icon-search">
        <Search size={16} aria-hidden="true" focusable="false"/>
        <input aria-label={text('Search icons')} placeholder={text('Search icons')} type="search" maxLength={80}
          value={query} onChange={event=>setQuery(event.target.value)}/>
      </div>
      {canReset&&<button type="button" disabled={busy} onClick={()=>setChoice(null)}>{text('Use suggested icon')}</button>}
      {everyday&&<section>
        <h3>{text('Everyday')}</h3>
        <IconOptions items={everyday[1]} {...options}/>
      </section>}
      <IconPanel {...{editor,busy}} custom={category.icon?.choice==='custom'}/>
      {!everyday&&!groups.length&&<p>{text('No matches. Try another name.')}</p>}
      {groups.map(([label,items])=><section key={label}>
        <h3>{text(label)}</h3>
        <IconOptions items={items} {...options}/>
      </section>)}</>;
}

function PanelButton({item,busy}:{item:ReturnType<typeof panelActions>[number];busy:boolean}){
  const plate=!!(item.primary&&item.subtitle);
  const body=plate?<>
      <span aria-hidden="true" className="category-generate-sparkle">{'✦'}</span>
      <span className="category-generate-copy"><strong>{item.label}</strong><small>{item.subtitle}</small></span>
      <span aria-hidden="true" className="category-generate-chevron">{'›'}</span>
    </>:item.label;
  return <button type="button" disabled={busy||item.disabled}
    className={item.primary?'icon-primary':undefined} onClick={item.run}>{body}</button>;
}

function IconPanel({editor,busy,custom=false}:{editor:IconGeneration;busy:boolean;custom?:boolean}){
  const text=iconCopy(useWebLanguage().language);
  const panel=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(editor.active)panel.current?.focus();
  },[editor.stage]);
  return <div className="category-icon-panel" ref={panel} tabIndex={-1}>
    <div role={editor.error?'alert':'status'}>{panelLines(editor,text).map((line,index)=><div key={index}>{line}</div>)}</div>
    {editor.stage==='concept'&&<label>{text('Icon concept')}
      <input maxLength={80} value={editor.concept} onChange={event=>editor.edit(event.target.value)}/>
    </label>}
    {editor.stage==='review'&&<TechnicalDetails editor={editor}/>}
    {editor.stage==='result'&&<GeneratedResult {...{editor}}/>}
    {panelActions(editor,text,custom).map(item=><PanelButton key={item.label} {...{item,busy}}/>)}
  </div>;
}

function TechnicalDetails({editor}:{editor:IconGeneration}){
  const text=iconCopy(useWebLanguage().language);
  const [expanded,setExpanded]=useState(false);
  return <>
    <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {text('Technical details')} <span aria-hidden="true">{expanded?'−':'+'}</span>
    </button>
    {expanded&&<div className="category-icon-settings">{technicalLines(editor,text).map(line=><div key={line}>{line}</div>)}</div>}
  </>;
}

function GeneratedResult({editor}:{editor:IconGeneration}){
  const text=iconCopy(useWebLanguage().language);
  return <>
    {editor.custom&&<>
      <div className="category-mask-samples">
        {[light,dark].map(colors=><span key={colors.canvas} style={{backgroundColor:colors.selection,color:colors.accent}}>
          <Mask draft={editor.custom!.draft} side={20}/><Mask draft={editor.custom!.draft} side={24}/>
        </span>)}
      </div>
      <label className="category-icon-check"><input type="checkbox" checked={editor.checked} onChange={()=>editor.toggle()}/>{text('No logos or text')}</label>
    </>}
    {editor.suggestion&&<Glyph path={getSymbol(editor.suggestion.key)!.path}/>}
    <p>{text('New requests may cost extra.')}</p>
  </>;
}

function Preview({category:preview,parent,merchant,amountLabel,current}:IconEditorProps&{current:boolean}){
  const text=iconCopy(useWebLanguage().language);
  return <>
      <div>{text(current?'Current icon':'Preview in Activity')}</div>
      <div className="category-icon-preview">
        <CategoryTile category={preview} parent={parent}/>
        <span>{merchant&&<strong>{merchant}</strong>}{preview.name}</span>
        <bdi>{amountLabel}</bdi>
      </div>
  </>;
}

function IconOptions({items,busy,selected,setChoice}:{
  items:ReturnType<typeof iconSections>['suggested']; busy:boolean; selected:string; setChoice(key:string):void;
}){
  const text=iconCopy(useWebLanguage().language);
  if(!items.length)return null;
  return <div className="category-icon-options">
    {items.map(item=><button type="button" aria-label={text(item.label)} key={item.key} title={text(item.label)}
      disabled={busy} aria-pressed={selected===item.key} onClick={()=>setChoice(item.key)}>
      <Glyph path={item.path}/>
    </button>)}
  </div>;
}

function CheckedLabel({current,suggested,custom}:{custom:boolean;current:ReturnType<typeof resolveIcon>;suggested:boolean}){
  const text=iconCopy(useWebLanguage().language);
  return <div className="category-icon-suggested">
        {suggested&&<h3>{text('Suggested')}</h3>}
        <strong role="status">✓ {text(custom?'Custom icon':current.symbol?.label??current.initial)}</strong>
      </div>;
}
