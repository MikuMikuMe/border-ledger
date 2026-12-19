import 'react-native-gesture-handler';
import '../global.css';
import React,{useEffect,useMemo,useState} from 'react';
import {AppRegistry,Button,Text,TextInput,useColorScheme,View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import NativeSession from '../src/native/specs/NativeSession';
import {CategoryServicesContext} from '../src/features/finance/categoryServices';
import {CategoryPicker} from '../src/features/finance/CategoryPicker';
import {palette} from '../src/components/ui/palette';
import {pulseText} from '../src/components/ui/typography';
import {symbolService} from './pulse-symbols.mjs';

const drafts=['','护肤','Apple','Quokka','Offline'];
function Draft({seed,next,dark}) {
  const p=palette(dark);
  const [name,setName]=useState(seed);
  const [selected,setSelected]=useState(seed);
  const service=useMemo(()=>symbolService(name),[name]);
  const copy=[pulseText.body,{color:p.ink}];
  return <CategoryServicesContext.Provider value={service}>
    <View style={{flex:1,gap:10,padding:20}}>
      <Text style={copy}>Sephora · −30.00 CAD</Text>
      {seed==='护肤'&&<TextInput accessibilityLabel="Seeded category name" value={name}
        style={[copy,{minHeight:48}]} onChangeText={value=>{setName(value);setSelected(value);}}/>}
      <CategoryPicker value={selected} onChange={setSelected} merchant="Sephora" amountLabel="−30.00 CAD" disabled={false} dark={dark}/>
      <Button title="Next synthetic draft" onPress={next}/>
    </View>
  </CategoryServicesContext.Provider>;
}

function Specimen(){
  const [ready,setReady]=useState(false);
  const [index,setIndex]=useState(-1);
  const dark=useColorScheme()==='dark';
  useEffect(()=>{NativeSession.getSnapshot().then(session=>setReady(session.state==='signed_out'));},[]);
  if(!ready)return <Text>Waiting for signed-out probe</Text>;
  return <SafeAreaProvider><SafeAreaView style={{flex:1,justifyContent:'center',backgroundColor:palette(dark).canvas}}>
    {index<0?<Button title="Start symbol draft" onPress={()=>setIndex(0)}/>
      :<Draft key={index} seed={drafts[index]} dark={dark} next={()=>setIndex((index+1)%drafts.length)}/>}
  </SafeAreaView></SafeAreaProvider>;
}
AppRegistry.registerComponent('BorderLedger',()=>Specimen);
