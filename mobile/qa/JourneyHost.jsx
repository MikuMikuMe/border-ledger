import {comparisonSeed,homeOwner} from './home-evidence.mjs';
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
import {initialize} from './services';
import {probeLanguage} from './language';
import {seedLedger} from './seed.mjs';

const Stack=createNativeStackNavigator();
function SeedChooser({navigation,onSeed,onLocale,locale}) {
  const today=new Date().toISOString().slice(0,10);
  return <View style={{flex:1,justifyContent:'center'}}>
    {[50,500].flatMap(count=>{
      const data=seedLedger(count,today);
      return ['Timing','Synthetic'].map(mode=><Button key={mode+count} title={[mode,'ledger',count,today,data.id].join(' ')}
        onPress={()=>{initialize(data,mode==='Timing');onSeed(data.id);}}/>);
    })}
    {[false,true].map(missing=><Button key={String(missing)} title={missing?'Pulse incomplete':'Pulse comparison'}
      onPress={()=>{const data=comparisonSeed(today,missing);initialize(data);onSeed(data.id);}}/>)}
    <Button title="Pulse discovery" onPress={()=>{
      const data=discoverySeed(today);initialize(data);onSeed(data.id);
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
  const dark=display.appearanceMode==='System'?scheme==='dark':display.appearanceMode==='Dark';
  if(!session)return <Text>Waiting for signed-out probe</Text>;
  return <SafeAreaProvider><MobileLanguageProvider key={locale} bridge={bridge} epoch={null} active>
    <StatusBar barStyle={statusBarStyle(seed?'shell':'login',dark)}/><AppUpdateCenter dark={dark} active sensitive={!seed} about={about}>
      <ProbeMotion reduced={display.reducedMotion}>
      <NavigationContainer theme={dark?DarkTheme:DefaultTheme} onStateChange={state=>setAbout(state?.routes[state.index]?.name==='About')}>
        <Stack.Navigator>
          {seed?<Stack.Screen name="Shell" options={{headerShown:false}}>{({navigation})=><AppShellScreen identity={homeOwner} dark={dark} initialDestination="overview" onAbout={()=>navigation.navigate('About')} onSignOut={async()=>setSeed(null)}/>}</Stack.Screen>:<>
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
