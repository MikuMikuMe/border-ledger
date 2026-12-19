import {icon} from '../../../../shared/ui/pulse';
import React from 'react';
import {View} from 'react-native';

export function PulseMark({color}: {color: string}) {
  const stroke = {position: 'absolute', borderColor: color, borderWidth: 3} as const;
  return <View accessible={false} pointerEvents="none" style={{width: icon.grid, height: icon.grid}}>
    <View style={{...stroke, top: 1.5, left: 1.5, width: 21, height: 12, borderRadius: 6, borderBottomLeftRadius: 0, borderBottomWidth: 0}}/>
    <View style={{...stroke, top: 10.5, left: 7, width: 16, height: 12, borderLeftWidth: 0, borderTopRightRadius: 6, borderBottomRightRadius: 6}}/>
    <View style={{position: 'absolute', top: 9, left: 1.5, width: 3, height: 10, backgroundColor: color, borderRadius: 2}}/>
    <View style={{position: 'absolute', top: 0, left: 12.5, width: 3, height: 24, backgroundColor: color, borderRadius: 2, transform: [{rotate: '38deg'}]}}/>
  </View>;
}
