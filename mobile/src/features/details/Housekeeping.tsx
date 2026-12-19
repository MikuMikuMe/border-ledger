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

function ReviewBody({dark,panel,send}:{dark:boolean;panel:Panel;send:Props['send']}){
  const [limit,setLimit]=useState(20);
  return <>
    {panel.status?<Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).error}]}>{panel.status}</Text>:null}
    {panel.notice?<Copy dark={dark}>{panel.notice}</Copy>:null}
    {panel.detail&&<Evidence dark={dark} detail={panel.detail}/>}
    {panel.detail?.spelling.length?<PublicShop dark={dark} send={send} identityOnly/>:null}
    {panel.options.slice(0,limit).map(item=><Action key={item.key??item.label} dark={dark} label={item.label}
      disabled={item.disabled} variant={item.primary?'primary':'disclosure'} onPress={item.run}/>)}
    {panel.options.length>limit&&<Action dark={dark} variant="disclosure" label={panel.t('more')} onPress={()=>setLimit(limit+20)}/>}
  </>;
}

export function Housekeeping({dark,send,refresh}:Props){
  const {language}=useMobileLanguage();
  const [,render]=useReducer(n=>n+1,0);
  const session=useMemo(()=>new HousekeepingSession(async body=>JSON.parse(await send(JSON.stringify(body))),render),[send]);
  useEffect(()=>()=>session.dispose(),[session]);
  const {remember}=useAccessibilityReturnFocus(!!session.page);
  const panel=reviewPanel(session,language,refresh);
  return <>
    {panel.launch.map(item=><Action key={item.label} dark={dark} label={item.label} variant="disclosure" onPress={item.run} onActivate={remember}/>)}
    {!session.page&&panel.status?<Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).ink}]}>{panel.status}</Text>:null}
    {session.page&&<DetailModal dark={dark} sheet title={panel.t(session.page)} compactClose onClose={()=>session.close()}>
      {panel.detail&&<Copy dark={dark} heading>{panel.label}</Copy>}
      <ReviewBody dark={dark} panel={panel} send={send}/>
    </DetailModal>}
  </>;
}
