import React,{useEffect,useMemo,useReducer,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {HousekeepingSession} from '../../../../shared/housekeeping-session';
import {reviewPanel} from '../../../../shared/i18n/housekeeping';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import {PublicShop} from '../budget/PublicShop';
import {CategoryTile} from '../finance/CategoryIcon';

type Panel=ReturnType<typeof reviewPanel>;
type Detail=NonNullable<Panel['detail']>;
type Props={dark:boolean;send(body:string):Promise<string>;refresh():Promise<unknown>};

function Payment({dark,row}:{dark:boolean;row:Detail['rows'][number]}){
  const p=palette(dark);
  const content=<View style={{gap:4,paddingVertical:12,borderTopWidth:1,borderColor:p.rule}}>
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8}}>
      {row.checked===undefined?<CategoryTile dark={dark} category={{name:row.category}}/>:
        <Text style={[pulseText.section,{color:p.accent}]}>{row.checked?'☑':'☐'}</Text>}
      <Text style={[pulseText.body,{color:p.ink,flexShrink:1}]}>{row.name}</Text>
      <Text style={[pulseText.amount,{color:p.ink,marginLeft:'auto'}]}>{row.amount}</Text>
    </View>
    <Copy dark={dark} muted>{row.detail}</Copy>
  </View>;
  if(row.checked===undefined)return content;
  return <Pressable accessibilityRole="checkbox" accessibilityState={{checked:row.checked}}
    accessibilityLabel={[row.name,row.amount,row.detail].join(' · ')} onPress={row.toggle}
    android_ripple={{color:p.ripple}}>{content}</Pressable>;
}

function Evidence({dark,detail}:{dark:boolean;detail:Detail}){
  return <>
    <Copy dark={dark}>{detail.reason}</Copy>
    {detail.spelling.map(item=><Action key={item.label} dark={dark} label={item.label} selected={item.checked} radio onPress={item.run}/>)}
    <Copy dark={dark} heading>{detail.count}</Copy>
    {detail.rows.map(row=><Payment key={row.id} row={row} dark={dark}/>)}
    {detail.impact.length>0&&<View style={{gap:8,padding:16,borderRadius:20,backgroundColor:palette(dark).selected}}>
      {detail.impact.map(line=><Copy key={line} dark={dark}>{line}</Copy>)}
    </View>}
  </>;
}

type BrowseRow={key?:string;label:string;meta?:string;checked?:boolean;note?:string;run():unknown;longPress?:()=>void};

function BrowseRowButton({dark,row}:{dark:boolean;row:BrowseRow}){
  const p=palette(dark);
  const selecting=row.checked!==undefined;
  const content=<View style={{gap:4,paddingVertical:12,borderTopWidth:1,borderColor:p.rule,minHeight:48,justifyContent:'center'}}>
    <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
      {selecting?<Text style={[pulseText.section,{color:p.accent}]}>{row.checked?'☑':'☐'}</Text>:null}
      <Text style={[pulseText.body,{color:p.ink,flexShrink:1}]}>{row.label}</Text>
    </View>
    {row.meta?<Copy dark={dark} muted>{row.meta}</Copy>:null}
    {row.note?<Copy dark={dark} muted>{row.note}</Copy>:null}
  </View>;
  return <Pressable accessibilityRole={selecting?'checkbox':'button'}
    accessibilityState={selecting?{checked:!!row.checked}:undefined}
    accessibilityLabel={[row.label,row.meta,row.note].filter(Boolean).join(' · ')}
    onPress={row.run} onLongPress={row.longPress}
    android_ripple={{color:p.ripple}} style={{minHeight:48}}>{content}</Pressable>;
}

function BrowseRows({dark,panel}:{dark:boolean;panel:Panel}){
  const rows=panel.options as BrowseRow[];
  if(!rows.length||!rows[0]?.meta)return null;
  return <>{rows.map(row=><BrowseRowButton key={row.key??row.label} dark={dark} row={row}/>)}</>;
}

function SelectionBar({dark,panel}:{dark:boolean;panel:Panel}){
  const bar=panel.bar??[];
  if(!bar.length)return null;
  return <View style={{gap:8}}>
    {bar.map(item=><Action key={item.label} dark={dark} label={item.label} disabled={item.disabled}
      variant={item.primary?'primary':'row'} onPress={item.run}/>)}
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

function SavedBar({dark,panel}:{dark:boolean;panel:Panel}){
  const saved=panel.saved;
  if(!saved)return null;
  return <View style={{gap:8,minHeight:48}}>
    <Copy dark={dark}>{saved.text}</Copy>
    {saved.options.map(item=><Action key={item.label} dark={dark} label={item.label} disabled={item.disabled}
      variant={item.primary?'primary':'row'} onPress={item.run}/>)}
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

function ReviewBody({dark,panel,send}:{dark:boolean;panel:Panel;send:Props['send']}){
  const isBrowse=panel.options.some(item=>Object.hasOwn(item,'meta'));
  return <>
    {panel.status?<Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).error}]}>{panel.status}</Text>:null}
    {panel.notice?<Copy dark={dark}>{panel.notice}</Copy>:null}
    {panel.detail&&<Evidence dark={dark} detail={panel.detail}/>}
    <ManyLines dark={dark} panel={panel}/>
    <SavedBar dark={dark} panel={panel}/>
    {isBrowse?<BrowseRows dark={dark} panel={panel}/>:<PagedActions dark={dark} panel={panel}/>}
    <SelectionBar dark={dark} panel={panel}/>
    {panel.detail?.spelling.length?<PublicShop dark={dark} send={send} identityOnly/>:null}
  </>;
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
    {panel.launch.map(item=><Action key={item.label} dark={dark} label={item.label} variant="disclosure" onPress={item.run} onActivate={remember}/>)}
    {!session.page&&panel.status?<Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).ink}]}>{panel.status}</Text>:null}
    {!session.page&&panel.saved?<SavedBar dark={dark} panel={panel}/>:null}
    {session.page&&<DetailModal dark={dark} sheet title={panel.t(session.page)} compactClose onClose={closeSheet}>
      {panel.detail&&<Copy dark={dark} heading>{panel.label}</Copy>}
      <ReviewBody dark={dark} panel={panel} send={send}/>
    </DetailModal>}
  </>;
}
