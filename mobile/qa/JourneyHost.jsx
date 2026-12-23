import {comparisonSeed,homeOwner} from './home-evidence.mjs';
import {pilotSeed} from './budget-pulse';
import {getReportWindows} from '../../src/domain/reporting';
import {discoverySeed} from './discovery-pulse';
import React,{useEffect,useMemo,useState} from 'react';
import {AccessibilityInfo,Button,StatusBar,Text,useColorScheme,View} from 'react-native';
import {DarkTheme,DefaultTheme,NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import NativeSession from '../src/native/specs/NativeSession';
import {AppShellScreen} from '../src/screens/AppShellScreen';
import {AboutScreen} from '../src/screens/AboutScreen';
import {ReducedMotionContext,statusBarStyle,watchSystemReducedMotion} from '../src/features/auth/presentationPolicy';
import {LoginScreen} from '../src/screens/LoginScreen';
import {AppUpdateCenter} from '../src/features/update/AppUpdateCenter';
import {MobileLanguageProvider} from '../src/i18n/mobile-language';
import NativePreferences from '../src/native/specs/NativePreferences';
import {initialize,setConditions,useStoredDisplay} from './services';
import {probeLanguage} from './language';
import {seedLedger} from './seed.mjs';

useStoredDisplay(NativePreferences);
const Stack=createNativeStackNavigator();
const secondOwner={userId:'ux-second',ledgerId:'ux-second-ledger'};
function conditionsSeed(second){
  const [day]=getReportWindows(new Date(),'America/Toronto'),data=comparisonSeed(day.end);
  if(!second)return data;
  return {...data,transactions:data.transactions.slice(0,3).map(row=>({...row,id:'second-'+row.id,merchant:'Second '+row.merchant}))};
}
function start(second){
  initialize(conditionsSeed(second),false,second?secondOwner:homeOwner);
  return second?'conditions-second':'conditions';
}
const networks={online:'slow',slow:'offline',offline:'online'},providers={answers:'refuses',refuses:'answers'};
// Only the conditions ledger shows this bar. It sits above the app, so an open draft does not cover it.
function ConditionsBar({seed,onSeed}){
  const [state,setState]=useState({network:'online',provider:'answers'});
  const change=next=>{setConditions(next);setState(current=>({...current,...next}));};
  return <View style={{flexDirection:'row',flexWrap:'wrap',paddingTop:72,backgroundColor:'#ffd54f'}}>
    <Button title={'QA network: '+state.network} onPress={()=>change({network:networks[state.network]})}/>
    <Button title={'QA provider: '+state.provider} onPress={()=>change({provider:providers[state.provider]})}/>
    <Button title={'QA owner: '+(seed==='conditions'?'first':'second')} onPress={()=>{
      onSeed(start(seed==='conditions'));setState({network:'online',provider:'answers'});
    }}/>
  </View>;
}
function SeedChooser({navigation,onSeed,onLocale,locale}) {
  const today=new Date().toISOString().slice(0,10);
  return <View style={{flex:1,justifyContent:'center'}}>
    {[50,500].flatMap(count=>{
      const data=seedLedger(count,today);
      return ['Timing','Synthetic'].map(mode=><Button key={mode+count} title={[mode,'ledger',count,today,data.id].join(' ')}
        onPress={()=>{initialize(data,mode==='Timing');onSeed(data.id);}}/>);
    })}
    {[false,true].map(missing=><Button key={String(missing)} title={missing?'Pulse incomplete':'Pulse comparison'}
      onPress={()=>{const [day]=getReportWindows(new Date(),'America/Toronto');const data=comparisonSeed(day.end,missing);initialize(data);onSeed(data.id);}}/>)}
    <Button title="Pulse conditions" onPress={()=>onSeed(start(false))}/>
    <Button title="Pulse discovery" onPress={()=>{
      const data=discoverySeed(today);initialize(data);onSeed(data.id);
    }}/>
    <Button title="Pilot budget guide" onPress={()=>{
      const [day]=getReportWindows(new Date(),'America/Toronto');const data=pilotSeed(day.end);initialize(data);onSeed(data.id);
    }}/>
    <Button title="Category conflict" onPress={()=>{
      const data=seedLedger(50,today);
      data.categories.find(item=>item.name==='Transport').categoryId='transport';
      initialize({...data,concurrentMove:{name:'Transport',parent:'Food'}});onSeed('category-conflict');
    }}/>
    <Button title="Preview signed-out Login" onPress={()=>navigation.navigate('Login')}/>
    <Button title={'Probe language: '+locale} onPress={()=>onLocale(locale==='en'?'zh-CN':'en')}/>
  </View>;
}

function ProbeMotion({reduced,children}){
  const [system,setSystem]=useState(true);
  useEffect(()=>watchSystemReducedMotion(AccessibilityInfo,setSystem).remove,[]);
  return <ReducedMotionContext.Provider value={reduced||system}>{children}</ReducedMotionContext.Provider>;
}

const isDark=(mode,scheme)=>mode==='System'?scheme==='dark':mode==='Dark';
const seedOwner=seed=>seed==='conditions-second'?secondOwner:homeOwner;
const showsAbout=state=>state?.routes[state.index]?.name==='About';

export default function JourneyHost() {
  const scheme=useColorScheme();
  const [session,setSession]=useState(null);
  const [locale,setLocale]=useState('en');
  const bridge=useMemo(()=>probeLanguage(locale),[locale]);
  const [display,setDisplay]=useState({appearanceMode:'System',filter:'All',reducedMotion:false});
  const [seed,setSeed]=useState(null);
  const [about,setAbout]=useState(false);
  useEffect(()=>{
    NativeSession.getSnapshot().then(value=>{if(value.state==='signed_out')setSession(value);}).catch(()=>{});
  },[]);
  const dark=isDark(display.appearanceMode,scheme);
  if(!session)return <Text>Waiting for signed-out probe</Text>;
  return <SafeAreaProvider><MobileLanguageProvider key={locale} bridge={bridge} epoch={null} active>
    <StatusBar barStyle={statusBarStyle(seed?'shell':'login',dark)}/><AppUpdateCenter dark={dark} active sensitive={!seed} about={about}>
      {seed?.startsWith('conditions')&&<ConditionsBar seed={seed} onSeed={setSeed}/>}
      <ProbeMotion reduced={display.reducedMotion}>
      <NavigationContainer theme={dark?DarkTheme:DefaultTheme} onStateChange={state=>setAbout(showsAbout(state))}>
        <Stack.Navigator>
          {seed?<Stack.Screen name="Shell" options={{headerShown:false}}>{({navigation})=><AppShellScreen key={seed} identity={seedOwner(seed)} dark={dark} initialDestination="overview" onAbout={()=>navigation.navigate('About')} onSignOut={async()=>setSeed(null)}/>}</Stack.Screen>:<>
            <Stack.Screen name="Seed" options={{headerShown:false}}>{({navigation})=><SeedChooser navigation={navigation} onSeed={setSeed} onLocale={setLocale} locale={locale}/>}</Stack.Screen>
            <Stack.Screen name="Login" options={{headerShown:false}}>{({navigation})=><LoginScreen session={session} display={display} active onAppearance={async mode=>setDisplay(current=>({...current,appearanceMode:mode}))} onAbout={()=>navigation.navigate('About')} onSignIn={async()=>navigation.navigate('Seed')}/>}</Stack.Screen>
          </>}
          <Stack.Screen name="About">{()=><AboutScreen dark={dark}/>}</Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>
      </ProbeMotion>
    </AppUpdateCenter>
  </MobileLanguageProvider></SafeAreaProvider>;
}
