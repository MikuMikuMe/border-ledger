import 'react-native-gesture-handler';
import '../global.css';
import React,{useEffect,useRef,useState} from 'react';
import {AccessibilityInfo,AppRegistry,ScrollView,Text,useColorScheme,useWindowDimensions} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {ReducedMotionContext,watchSystemReducedMotion} from '../src/features/auth/presentationPolicy';
import {useAccessibilityReturnFocus} from '../src/features/finance/accessibilityFocus';
import {DetailModal} from '../src/components/ui/DetailModal';
import {DateField} from '../src/components/ui/DatePicker';
import {ChartSelection,Money,PulseRow,Status} from '../src/components/ui/PulseControls';
import {palette} from '../src/components/ui/palette';
import {pulseText} from '../src/components/ui/typography';

import NativeSession from '../src/native/specs/NativeSession';

function Specimen(){
  const [ready,setReady]=useState(false);
  useEffect(()=>{NativeSession.getSnapshot().then(session=>setReady(session.state==='signed_out'));},[]);
  return ready?<Controls/>:null;
}

function Controls(){
  const dark=useColorScheme()==='dark',p=palette(dark);
  const [reduced,setReduced]=useState(false);
  const [open,setOpen]=useState(false),[saved,setSaved]=useState(false);
  const [date,setDate]=useState('2026-11-01'),[draft,setDraft]=useState(date);
  const [month,setMonth]=useState('2026-11'),[index,setIndex]=useState(0);
  const previous=useRef(date),button=useRef(null),{remember}=useAccessibilityReturnFocus(open);
  useEffect(()=>{
    const sub=watchSystemReducedMotion(AccessibilityInfo,setReduced);
    return ()=>sub.remove();
  },[]);
  const {fontScale,width,height}=useWindowDimensions();
  useEffect(()=>{
    console.log('PULSE_CONTROLS '+JSON.stringify({reduced,fontScale,width,height,index,date,draft,open,saved,month}));
  },[reduced,fontScale,width,height,index,date,draft,open,saved,month]);
  function edit(){
    remember(button);
    setDraft(date);
    setOpen(true);
  }
  function save(){
    previous.current=date;
    setDate(draft);
    setSaved(true);
    setOpen(false);
  }
  return <SafeAreaProvider><ReducedMotionContext.Provider value={reduced}>
    <SafeAreaView style={{flex:1,backgroundColor:p.canvas}}>
      <ScrollView contentContainerStyle={{padding:20,gap:12}}>
        <Text style={[pulseText.section,{color:p.ink}]}>Refund</Text>
        <Money dark={dark} amount="−9,007,199,254,740.99" currency="CAD"/>
        <PulseRow dark={dark} label="Edit payment" buttonRef={button} onPress={edit} primary/>
        <Text style={[pulseText.body,{color:p.ink}]}>{date}</Text>
        <Status dark={dark} message={saved?'Payment saved':''}
          undo={saved?{label:'Undo',onPress:()=>{setDate(previous.current);setSaved(false);}}:undefined}/>
        <DateField dark={dark} label="Month" value={month} monthOnly onChange={setMonth}/>
        <ChartSelection dark={dark} label="Spending" points={['Nov 1','Nov 2','Nov 3']} index={index} onSelect={setIndex}/>
      </ScrollView>
      {open?<DetailModal dark={dark} title="Edit payment" sheet compactClose onClose={()=>setOpen(false)}
        footer={<PulseRow dark={dark} label="Save" primary onPress={save}/>}>
        <DateField dark={dark} label="Date" value={draft} onChange={setDraft}/>
      </DetailModal>:null}
    </SafeAreaView>
  </ReducedMotionContext.Provider></SafeAreaProvider>;
}

AppRegistry.registerComponent('BorderLedger',()=>Specimen);
