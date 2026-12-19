import 'react-native-gesture-handler';
import '../global.css';
import React, {useEffect, useState} from 'react';
import {AppRegistry, Pressable, StatusBar, useColorScheme, useWindowDimensions, View} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {palette} from '../src/components/ui/palette';
import {Text} from '../src/components/ui/text';
import {pulseText} from '../src/components/ui/typography';
import {PulseMark} from '../src/components/ui/PulseMark';
import {statusBarStyle} from '../src/features/auth/presentationPolicy';
import NativePreferences from '../src/native/specs/NativePreferences';
import NativeSession from '../src/native/specs/NativeSession';
import {content} from './pulse-specimen.mjs';

const row = {flexDirection: 'row', alignItems: 'baseline', gap: 8};
const colors = ['canvas', 'surface', 'selection', 'ink', 'muted', 'accent', 'onAccent',
  'comparison', 'attention', 'error', 'rule', 'boundary'];

function Samples({dark, appearanceMode, choose}) {
  const p = palette(dark);
  const {fontScale} = useWindowDimensions();
  const fallback = fontScale >= 1.25;
  function sample(id, role, color = p.ink) {
    const face = pulseText[role];
    const fontFamily = fallback ? 'PulseQaMissingFace' : face.fontFamily;
    const text = content[id] ?? id;
    function measure({nativeEvent: {lines}}) {
      console.log('PX7 ' + JSON.stringify({id, role, fontFamily, fontScale, dark, appearanceMode, lines}));
    }
    return <Text key={id} style={[face, {fontFamily, color}]} onTextLayout={measure}>{text}</Text>;
  }
  return <SafeAreaView style={{flex: 1, backgroundColor: p.canvas}}>
    <StatusBar barStyle={statusBarStyle('shell', dark)}/>
    <View style={{padding: 20, gap: 16}}>
      <View style={{...row, alignItems: 'center'}}>
        <PulseMark color={p.accent}/>{sample('title', 'page')}
      </View>
      <View style={row}>{sample('total', 'hero')}{sample('currency', 'support', p.muted)}</View>
      <View style={{...row, justifyContent: 'space-between'}}>
        {sample('merchant', 'body')}{sample('expense', 'amount')}
      </View>
      {sample('refund', 'amount', p.accent)}
      {sample('mixed', 'section')}
      {sample('french', 'body')}
      {sample('chinese', 'support', p.muted)}
      <View style={{...row, justifyContent: 'space-between'}}>
        {Array.from('0123456789', digit => sample(digit, 'amount'))}
      </View>
      <View style={{flexDirection: 'row'}}>
        {colors.map(key => <View key={key} style={{flex: 1, height: 24, backgroundColor: p[key]}}/>)}
      </View>
      <View style={row}>
        {['Light', 'Dark', 'System'].map(mode => {
          const selected = appearanceMode === mode;
          return <Pressable key={mode} accessibilityLabel={mode} accessibilityRole="button"
            accessibilityState={{selected}} onPress={() => choose(mode)}
            style={{flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center',
              backgroundColor: selected ? p.accent : p.selection, borderRadius: 12}}>
            {sample(mode, 'support', selected ? p.onAccent : p.ink)}
          </Pressable>;
        })}
      </View>
    </View>
  </SafeAreaView>;
}

function Specimen() {
  const scheme = useColorScheme();
  const [display, setDisplay] = useState(null);
  useEffect(() => {
    NativeSession.getSnapshot().then(async session => {
      if (session.state === 'signed_out') setDisplay(await NativePreferences.getSnapshot());
    });
  }, []);
  if (!display) return null;
  const {appearanceMode} = display;
  const dark = appearanceMode === 'System' ? scheme === 'dark' : appearanceMode === 'Dark';
  const choose = async mode => setDisplay(await NativePreferences.updateDisplay({...display, appearanceMode: mode}));
  return <SafeAreaProvider>
    <Samples key={appearanceMode + dark} {...{dark, appearanceMode, choose}}/>
  </SafeAreaProvider>;
}

AppRegistry.registerComponent('BorderLedger', () => Specimen);
