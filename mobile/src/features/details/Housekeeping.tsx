import React,{useEffect,useMemo,useReducer,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {HousekeepingSession} from '../../../../shared/housekeeping-session';
import {reviewPanel} from '../../../../shared/i18n/housekeeping';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import {useAccessibilityReturnFocus,type FocusTarget} from '../finance/accessibilityFocus';
import {PublicShop} from '../budget/PublicShop';
import {CategoryTile} from '../finance/CategoryIcon';

type Panel=ReturnType<typeof reviewPanel>;
type Detail=NonNullable<Panel['detail']>;
type PaymentRow=Detail['rows'][number];
type PanelOption={label:string;disabled?:boolean;primary?:boolean;key?:string;run():unknown};
type PanelAction={label:string;disabled?:boolean;primary?:boolean;run():unknown};
type Props={dark:boolean;send(body:string):Promise<string>;refresh():Promise<unknown>};

function PaymentMark({dark,row}:{dark:boolean;row:PaymentRow}){
  const p=palette(dark);
  if(row.checked===undefined)return <CategoryTile dark={dark} category={{name:row.category}}/>;
  return <Text style={[pulseText.section,{color:p.accent}]}>{row.checked?'☑':'☐'}</Text>;
}
function PaymentContent({dark,row}:{dark:boolean;row:PaymentRow}){
  const p=palette(dark);
  return <View style={{gap:4,paddingVertical:12,borderTopWidth:1,borderColor:p.rule}}>
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8}}>
      <PaymentMark dark={dark} row={row}/>
      <Text style={[pulseText.body,{color:p.ink,flexShrink:1}]}>{row.name}</Text>
      <Text style={[pulseText.amount,{color:p.ink,marginLeft:'auto'}]}>{row.amount}</Text>
    </View>
    <Copy dark={dark} muted>{row.detail}</Copy>
  </View>;
}
function Payment({dark,row}:{dark:boolean;row:PaymentRow}){
  const p=palette(dark);
  const content=<PaymentContent dark={dark} row={row}/>;
  if(row.checked===undefined)return content;
  return <Pressable accessibilityRole="checkbox" accessibilityState={{checked:row.checked}}
    accessibilityLabel={[row.name,row.amount,row.detail].join(' · ')} onPress={row.toggle}
    android_ripple={{color:p.ripple}}>{content}</Pressable>;
}

function SpellingChoices({dark,detail}:{dark:boolean;detail:Detail}){
  return <>{detail.spelling.map(item=><Action key={item.label} dark={dark} label={item.label} selected={item.checked} radio onPress={item.run}/>)}</>;
}
function PaymentRows({dark,detail}:{dark:boolean;detail:Detail}){
  return <>{detail.rows.map(row=><Payment key={row.id} row={row} dark={dark}/>)}</>;
}
function ImpactLines({dark,detail}:{dark:boolean;detail:Detail}){
  if(detail.impact.length===0)return null;
  return <View style={{gap:8,padding:16,borderRadius:20,backgroundColor:palette(dark).selected}}>
    {detail.impact.map(line=><Copy key={line} dark={dark}>{line}</Copy>)}
  </View>;
}
function Evidence({dark,detail}:{dark:boolean;detail:Detail}){
  return <>
    <Copy dark={dark}>{detail.reason}</Copy>
    <SpellingChoices dark={dark} detail={detail}/>
    <Copy dark={dark} heading>{detail.count}</Copy>
    <PaymentRows dark={dark} detail={detail}/>
    <ImpactLines dark={dark} detail={detail}/>
  </>;
}

type BrowseRow={key?:string;label:string;meta?:string;metaValue?:string;checked?:boolean;note?:string;run():unknown;longPress?:()=>void};

function BrowseMark({dark,row}:{dark:boolean;row:BrowseRow}){
  if(row.checked===undefined)return null;
  const p=palette(dark);
  return <Text style={[pulseText.section,{color:p.accent}]}>{row.checked?'☑':'☐'}</Text>;
}
function BrowseContent({dark,row}:{dark:boolean;row:BrowseRow}){
  const p=palette(dark);
  return <View style={{gap:4,paddingVertical:12,borderTopWidth:1,borderColor:p.rule,minHeight:48,justifyContent:'center'}}>
    <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
      <BrowseMark dark={dark} row={row}/>
      <Text style={[pulseText.body,{color:p.ink,flexShrink:1}]}>{row.label}</Text>
    </View>
    <BrowseMeta dark={dark} row={row}/>
    <BrowseNote dark={dark} row={row}/>
  </View>;
}
function BrowseMeta({dark,row}:{dark:boolean;row:BrowseRow}){
  if(!row.meta)return null;
  return <Copy dark={dark} muted>{row.meta}</Copy>;
}
function BrowseNote({dark,row}:{dark:boolean;row:BrowseRow}){
  if(!row.note)return null;
  return <Copy dark={dark} muted>{row.note}</Copy>;
}
function BrowseRowButton({dark,row}:{dark:boolean;row:BrowseRow}){
  const p=palette(dark);
  const selecting=row.checked!==undefined;
  const content=<BrowseContent dark={dark} row={row}/>;
  return <Pressable accessibilityRole={selecting?'checkbox':'button'}
    accessibilityState={selecting?{checked:!!row.checked}:undefined}
    accessibilityLabel={row.label}
    accessibilityValue={row.metaValue?{text:row.metaValue}:undefined}
    accessibilityHint={row.note||undefined}
    onPress={row.run} onLongPress={row.longPress}
    android_ripple={{color:p.ripple}} style={{minHeight:48}}>{content}</Pressable>;
}

function browseRows(panel:Panel){
  return panel.options as BrowseRow[];
}
function BrowseRows({dark,panel}:{dark:boolean;panel:Panel}){
  const rows=browseRows(panel);
  if(!rows.length)return null;
  return <>{rows.map(row=><BrowseRowButton key={row.key??row.label} dark={dark} row={row}/>)}</>;
}

function actionVariant(primary:boolean|undefined){
  return primary?'primary':'row';
}
function SelectionBar({dark,panel}:{dark:boolean;panel:Panel}){
  const bar=panel.bar??[];
  if(!bar.length)return null;
  return <View style={{gap:8}}>
    {bar.map(item=><Action key={item.label} dark={dark} label={item.label} disabled={item.disabled}
      variant={actionVariant(item.primary)} onPress={item.run}/>)}
  </View>;
}

function ManyLines({dark,panel}:{dark:boolean;panel:Panel}){
  const p=palette(dark);
  const lines=panel.lines??[];
  if(!lines.length)return null;
  return <View>
    {lines.map(line=><View key={line.proposalId} style={{gap:4,paddingVertical:12,borderTopWidth:1,borderColor:p.rule,minHeight:48}}>
      <Copy dark={dark}>{line.shop}</Copy>
      <Copy dark={dark} muted>{line.detail}</Copy>
      <Action dark={dark} label={panel.t('remove')} variant="disclosure" onPress={line.remove??(()=>{})}/>
    </View>)}
  </View>;
}

function SavedActions({dark,saved}:{dark:boolean;saved:NonNullable<Panel['saved']>}){ 
  return <>{saved.options.map(item=><Action key={item.label} dark={dark} label={item.label} disabled={item.disabled}
    variant={item.primary?'primary':'row'} onPress={item.run}/>)}</>;
}
function SavedBar({dark,panel}:{dark:boolean;panel:Panel}){
  const saved=panel.saved;
  if(!saved)return null;
  return <View style={{gap:8,minHeight:48}}>
    <Copy dark={dark}>{saved.text}</Copy>
    <SavedActions dark={dark} saved={saved}/>
  </View>;
}

function PagedActions({dark,panel}:{dark:boolean;panel:Panel}){
  const [limit,setLimit]=useState(20);
  const options=panel.options;
  return <>
    {options.slice(0,limit).map(item=><Action key={item.key??item.label} dark={dark} label={item.label}
      disabled={item.disabled} variant={item.primary?'primary':'disclosure'} onPress={item.run}/>)}
    {options.length>limit&&<Action dark={dark} variant="disclosure" label={panel.t('more')} onPress={()=>setLimit(limit+20)}/>}
  </>;
}

function PanelStatus({dark,panel}:{dark:boolean;panel:Panel}){
  if(!panel.status)return null;
  return <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).error}]}>{panel.status}</Text>;
}
function PanelNotice({dark,panel}:{dark:boolean;panel:Panel}){
  if(!panel.notice)return null;
  return <Copy dark={dark}>{panel.notice}</Copy>;
}
function PanelDetail({dark,panel}:{dark:boolean;panel:Panel}){
  if(!panel.detail)return null;
  return <Evidence dark={dark} detail={panel.detail}/>;
}
function PanelPicker({dark,panel,isBrowse}:{dark:boolean;panel:Panel;isBrowse: boolean}){
  if(isBrowse)return <BrowseRows dark={dark} panel={panel}/>;
  return <PagedActions dark={dark} panel={panel}/>;
}
function ReviewBody({dark,panel,send}:{dark:boolean;panel:Panel;send:Props['send']}){
  const isBrowse=panel.options.some(item=>Object.hasOwn(item,'meta')||Object.hasOwn(item,'metaValue'));
  return <>
    <PanelStatus dark={dark} panel={panel}/>
    <PanelNotice dark={dark} panel={panel}/>
    <PanelDetail dark={dark} panel={panel}/>
    <ManyLines dark={dark} panel={panel}/>
    <SavedBar dark={dark} panel={panel}/>
    <PanelPicker dark={dark} panel={panel} isBrowse={isBrowse}/>
    <SelectionBar dark={dark} panel={panel}/>
    {panel.detail?.spelling.length?<PublicShop dark={dark} send={send} identityOnly/>:null}
  </>;
}

function LaunchActions({dark,panel,remember}:{dark:boolean;panel:Panel;remember:(ref:FocusTarget)=>void}){
  return <>{panel.launch.map(item=><Action key={item.label} dark={dark} label={item.label} variant="disclosure" onPress={item.run} onActivate={remember}/>)}</>;
}
type SessionPage='list'|'history'|undefined;
function HomeStatus({dark,panel,sessionPage}:{dark:boolean;panel:Panel;sessionPage:SessionPage}){
  if(sessionPage||!panel.status)return null;
  return <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).ink}]}>{panel.status}</Text>;
}
function HomeSaved({dark,panel,sessionPage}:{dark:boolean;panel:Panel;sessionPage:SessionPage}){
  if(sessionPage||!panel.saved)return null;
  return <SavedBar dark={dark} panel={panel}/>;
}
function HomeSheet({dark,panel,send,sessionPage,closeSheet}:{dark:boolean;panel:Panel;send:Props['send'];sessionPage:SessionPage;closeSheet():void}){
  if(!sessionPage)return null;
  return <DetailModal dark={dark} sheet dismissOutside title={panel.t(sessionPage)} compactClose onClose={closeSheet}>
    {panel.detail&&<Copy dark={dark} heading>{panel.label}</Copy>}
    <ReviewBody dark={dark} panel={panel} send={send}/>
  </DetailModal>;
}
export function Housekeeping({dark,send,refresh}:Props){
  const {language}=useMobileLanguage();
  const [,render]=useReducer(n=>n+1,0);
  const session=useMemo(()=>new HousekeepingSession(async body=>JSON.parse(await send(JSON.stringify(body))),render),[send]);
  useEffect(()=>()=>session.dispose(),[session]);
  const {remember}=useAccessibilityReturnFocus(!!session.page);
  const panel=reviewPanel(session,language,refresh);
  const closeSheet=()=>{
    if(session.back())return;
    session.close();
  };
  return <>
    <LaunchActions dark={dark} panel={panel} remember={remember}/>
    <HomeStatus dark={dark} panel={panel} sessionPage={session.page}/>
    <HomeSaved dark={dark} panel={panel} sessionPage={session.page}/>
    <HomeSheet dark={dark} panel={panel} send={send} sessionPage={session.page} closeSheet={closeSheet}/>
  </>;
}
