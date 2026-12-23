import React from 'react';
import {Image, View} from 'react-native';
import {pulseMarkAssets} from './pulseIconAssets';

export function PulseMark({dark}: {dark: boolean}) {
  return <View accessible={false} pointerEvents="none">
    <Image accessible={false} source={pulseMarkAssets[dark ? 'dark' : 'light']} style={{width: 24, height: 24}}/>
  </View>;
}
