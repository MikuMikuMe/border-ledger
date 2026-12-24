import React,{useLayoutEffect,useReducer,useState} from 'react';
import {Alert,Dimensions,Keyboard,Linking,Pressable,Switch,Text,TextInput,View} from 'react-native';
import {PublicShopSession} from '../../../../shared/public-shop-session';
import {regions,type PublicEvidence} from '../../../../shared/public-shop';
import {shopCopy} from '../../../../shared/i18n/public-shop';
import {RouteScroll} from '../../components/ui/RouteRefresh';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {Action,Copy} from '../finance/FinanceViews';
import {DetailModal} from '../../components/ui/DetailModal';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import {createAiConsentStore,aiConsentMessage} from '../../../../shared/ai-consent';
import {mobilePulsePreferences} from '../pulse/preferences';
import {openAiRevision} from '../../../../shared/ai-consent-ui';
import NativeAnalysis from '../../native/specs/NativeAnalysis';

/** The current OpenAI configuration revision for the one-time consent. */
async function openAiConfigurationRevision(){
  const settings=JSON.parse(await NativeAnalysis.execute('settings','{}')) as {configurations:{provider:string;revision:string}[]};
  return openAiRevision(settings.configurations);
}

type Props={dark:boolean;owner?:{userId:string;ledgerId:string};send(body:string):Promise<string>;identityOnly?:boolean;approvalScope?:string};
type Content={dark:boolean;copy:ReturnType<typeof shopCopy>;session:PublicShopSession};

function SourceLink({dark,copy,host,url,checked}:Pick<Content,'dark'|'copy'>&{host:string;url:string;checked:string}){
  const [failed,setFailed]=useState(false);
  return <>
    <Pressable accessibilityRole="link" accessibilityLabel={host} style={{minHeight:48,justifyContent:'center'}}
      onPress={()=>void Linking.openURL(url).catch(()=>setFailed(true))}>
      <Text style={[pulseText.amount,{textDecorationLine:'underline',color:palette(dark).accent}]}>{host.replace(/\.(?=[^.]+\.)/g,'.\u200b')}</Text>
    </Pressable>
    <Copy dark={dark} muted>{failed?copy.t('linkError'):checked}</Copy>
  </>;
}

function Source({dark,copy,result}:Omit<Content,'session'>&{result:PublicEvidence}){
  const {title,checked,host,dates}=copy.finding(result);
  const colors=palette(dark);
  return <View style={{gap:8,backgroundColor:colors.selection,borderRadius:20,padding:16}} accessibilityLiveRegion="polite">
    <Copy dark={dark} heading>{title}</Copy>
    {dates?<Copy dark={dark}>{dates}</Copy>:null}
    <SourceLink dark={dark} copy={copy} host={host} url={result.url} checked={checked}/>
  </View>;
}

function Region({session,dark,copy}:Content){
  const [open,setOpen]=useState(false);
  const {region}=session.input;
  return <>
    <Action variant="disclosure" dark={dark} label={region||copy.t('region')} expanded={open} onPress={()=>setOpen(!open)}/>
    {open&&regions.map(item=><Action key={item} dark={dark} label={item} selected={region===item} radio
      onPress={()=>{session.edit({region:item});setOpen(false);}}/>)}
  </>;
}

function useNameInset(active:boolean,ref:React.RefObject<React.ComponentRef<typeof TextInput>|null>){
  const [inset,setInset]=useState(0);
  useLayoutEffect(()=>{
    if(!active){setInset(0);return;}
    const show=Keyboard.addListener('keyboardDidShow',event=>{
      if(ref.current?.isFocused())setInset(event.endCoordinates.height);
    });
    const hide=Keyboard.addListener('keyboardDidHide',()=>setInset(0));
    return ()=>{show.remove();hide.remove();};
  },[active,ref]);
  // Android can delay or omit keyboardDidShow. Allow scrolling as soon as focus arrives.
  const reserve=()=>setInset(Keyboard.metrics()?.height??Dimensions.get('window').height);
  return {inset,reserve,onBlur:()=>setInset(0)};
}

function useNameFocus(active:boolean){
  const route=React.useContext(RouteScroll);
  const ref=React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const {inset,reserve,onBlur}=useNameInset(active,ref);
  const reveal=()=>{
    const scroll=route?.current;
    const content=scroll?.getInnerViewRef();
    if(!scroll||!content)return;
    ref.current?.measureLayout(content,(_x,y)=>{
      if(ref.current?.isFocused())scroll.scrollTo({y:Math.max(0,y-16),animated:false});
    });
  };
  const onFocus=()=>{
    if(!active)return;
    reserve();
    reveal();
  };
  return {inset,reveal,input:{ref,onFocus,onBlur}};
}

function OfferConsent({dark,session,copy:{t}}:Content){
  const {offerConsent}=session.input;
  const colors=palette(dark);
  return <>
    <Pressable accessibilityLabel={t('consent')} accessibilityRole="switch" accessibilityState={{checked:offerConsent}}
      onPress={()=>session.edit({offerConsent:!offerConsent})} style={{minHeight:48,flexDirection:'row',gap:12,alignItems:'center'}}>
      <Text style={[pulseText.body,{flex:1,color:colors.ink}]}>{t('consent')}</Text>
      <Switch accessible={false} importantForAccessibility="no" pointerEvents="none" value={offerConsent}/>
    </Pressable>
    <Copy dark={dark} muted>{t('follow')}</Copy>
  </>;
}

type ShopFields=Content&{focus:ReturnType<typeof useNameFocus>['input']};
function ShopName({dark,session,copy:{t},focus}:ShopFields){
  const colors=palette(dark);
  return <TextInput {...focus} accessibilityLabel={t('name')} placeholder={t('name')} placeholderTextColor={colors.muted}
      maxLength={80} autoCorrect={false} value={session.input.name} onChangeText={value=>session.edit({name:value})}
      style={[pulseText.body,{color:colors.ink,minHeight:48,borderWidth:1,borderColor:colors.boundary,borderRadius:12,padding:12,backgroundColor:colors.surface}]}/>;
}

function Fields(props:ShopFields){
  const {dark,session,copy:{t}}=props;
  const {topic}=session.input;
  return <>
    {topic!=='identity'&&(['history','offers'] as const).map(item=><Action dark={dark} key={item} label={t(item)}
      radio selected={topic===item} onPress={()=>session.edit({topic:item})}/>)}
    <Copy dark={dark} muted>{t('help')}</Copy>
    <ShopName {...props}/>
    <Region {...props}/>
    {topic==='offers'?<OfferConsent dark={dark} session={session} copy={props.copy}/>:<Copy dark={dark} muted>{t(topic==='identity'?'corroborate':'learn')}</Copy>}
  </>;
}

function ReviewPlan({dark,copy:{t},plan}:{dark:boolean;copy:Content['copy'];plan:NonNullable<PublicShopSession['review']>['plan']}){
  const [expanded,setExpanded]=useState(false);
  return <View style={{gap:8,backgroundColor:palette(dark).selection,borderRadius:20,padding:16}}>
    <Copy dark={dark} heading>{t('model')} · {plan.model}</Copy>
    <Copy dark={dark}>{plan.endpoint}</Copy>
    <Copy dark={dark}>{t('charge')}</Copy>
    <Action variant="disclosure" dark={dark} label={t('exact')} expanded={expanded} onPress={()=>setExpanded(!expanded)}/>
    {expanded&&<Text selectable style={[pulseText.support,{color:palette(dark).ink}]}>{plan.prompt}</Text>}
  </View>;
}

function Decision({session,dark,copy}:Content){
  const {t}=copy;
  if(session.busy)return <Action dark={dark} label={t('stop')} onPress={()=>session.stop()}/>;
  const plan=session.review?.plan;
  return <>
    {plan&&<ReviewPlan dark={dark} copy={copy} plan={plan}/>}
    {!session.result&&<Action dark={dark} variant="primary" disabled={!session.ready} label={t(plan?'send':'review')} onPress={()=>void session.submit()}/>}
  </>;
}

function ShopPanel(props:ShopFields){
  const {dark,copy,session}=props;
  return <>
    <Fields {...props}/>
    <Decision dark={dark} copy={copy} session={session}/>
    {copy.message?<Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).ink}]}>{copy.message}</Text>:null}
    {session.result&&<Source dark={dark} copy={copy} result={session.result}/>}
  </>;
}

function useShopSession({owner,send,identityOnly,approvalScope}:Props){
  const [,render]=useReducer(n=>n+1,0);
  const {t,language}=useMobileLanguage();
  const [session]=useState(()=>{const created=new PublicShopSession(async body=>JSON.parse(await send(JSON.stringify(body))),render,owner,identityOnly);const preferences=mobilePulsePreferences(NativeAnalysis);created.setConsent({
    store:createAiConsentStore(preferences),
    read:()=>preferences.read(),
    revision:openAiConfigurationRevision,
    prompt:question=>new Promise<boolean>(resolve=>Alert.alert(question.title,question.message,[{text:question.cancel,style:'cancel',onPress:()=>resolve(false)},{text:question.allow,onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)})),
    labels:{title:t('Allow AI?'),message:aiConsentMessage('openai',language),allow:t('Allow'),cancel:t('Cancel')},
  });return created;});
  useLayoutEffect(()=>{
    if(approvalScope)session.edit({});
    return ()=>session.dispose();
  },[session,approvalScope]);
  return session;
}

export function PublicShop(options:Props){
  const {dark,identityOnly}=options;
  const [open,setOpen]=useState(false);
  const session=useShopSession(options);
  const copy=shopCopy(useMobileLanguage().language,session);
  const props={dark,copy,session};
  const {remember}=useAccessibilityReturnFocus(open);
  const {input}=useNameFocus(false);
  const close=()=>{session.stop();setOpen(false);};
  return <View style={{gap:8,borderTopWidth:1,borderColor:palette(dark).rule,paddingTop:8}}>
    <Action dark={dark} variant="navigate" label={copy.launch} onActivate={remember} onPress={()=>setOpen(true)}/>
    {open&&<DetailModal dark={dark} sheet dismissOutside compactClose title={copy.launch} onClose={close}>
      <ShopPanel {...props} focus={input}/>
    </DetailModal>}
  </View>;
}
