import React from 'react';
import {Image} from 'react-native';
import {pulseIcons} from '../../../../shared/ui/pulse';
import {pulseIconAssets} from './pulseIconAssets';

export function PulseIcon({name, color, size}: {name: keyof typeof pulseIcons; color: string; size?: number}) {
  const side = size ?? pulseIcons[name].grid;
  return <Image accessible={false} source={pulseIconAssets[name]} style={{width: side, height: side, tintColor: color}}/>;
}
