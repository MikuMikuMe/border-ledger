import {pulseText} from './typography';
import React from 'react';
import {StyleSheet,Text} from 'react-native';
import {palette} from './palette';

export function Copy({dark,children,heading=false,error=false,muted=false}:{dark:boolean;children:React.ReactNode;heading?:boolean;error?:boolean;muted?:boolean}) {
  const p=palette(dark);return <Text accessibilityRole={heading?'header':undefined} style={[styles.copy,{color:error?p.error:muted?p.muted:p.text},heading&&styles.heading]}>{children}</Text>;
}

const styles=StyleSheet.create({
  copy:{...pulseText.body,flexShrink:1},
  heading:{...pulseText.section,marginTop:12},
});

export const copyStyle=styles.copy;
