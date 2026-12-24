import React from 'react';
import {Pressable,Text,View} from 'react-native';
import {shape} from '../../../../shared/ui/pulse';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import type {FocusTarget} from './accessibilityFocus';

// One line of the Add form: what it is on the left, its value on the right.
type EntryLineProps={dark:boolean;label:string;first?:boolean;children:React.ReactNode;onPress?:()=>void;actionLabel?:string;actionValue?:string;disabled?:boolean;actionRef?:FocusTarget};
function entryLineStyle(dark:boolean,first?:boolean){
  const colors=palette(dark);
  return {minHeight:64,flexDirection:'row' as const,flexWrap:'wrap' as const,alignItems:'center' as const,columnGap:12,borderColor:colors.border,borderBottomWidth:1,borderTopWidth:first?1:0};
}
function EntryLineContent({dark,label,children}:{dark:boolean;label:string;children:React.ReactNode}){
  const colors=palette(dark);
  return <>
    <Text importantForAccessibility="no" accessible={false} style={[pulseText.body,{color:colors.muted,maxWidth:'40%'}]}>{label}</Text>
    <View style={{flexGrow:1,flexShrink:1,flexBasis:150,flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:8}}>{children}</View>
  </>;
}
export function EntryLine({dark,label,first,children,onPress,actionLabel,actionValue,disabled,actionRef}:EntryLineProps){
  const colors=palette(dark);
  if(!onPress)return <View style={entryLineStyle(dark,first)}><EntryLineContent dark={dark} label={label}>{children}</EntryLineContent></View>;
  return <Pressable ref={actionRef} accessibilityRole="button" accessibilityLabel={actionLabel??label} accessibilityValue={actionValue?{text:actionValue}:undefined}
    accessibilityState={{disabled}} disabled={disabled} onPress={onPress} android_ripple={{color:colors.ripple}} style={entryLineStyle(dark,first)}>
    <EntryLineContent dark={dark} label={label}>{children}</EntryLineContent>
  </Pressable>;
}

export function LineValue({dark,label,value,text,icon,disabled,expanded,actionRef,onPress,fullRow}:{dark:boolean;label:string;value:string;text:string;icon:'next'|'down';disabled?:boolean;expanded?:boolean;actionRef?:FocusTarget;onPress():void;fullRow?:boolean}){
  const colors=palette(dark);
  return <Pressable ref={actionRef} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{text:value}} accessibilityState={{disabled,expanded}} disabled={disabled} onPress={onPress}
    android_ripple={{color:colors.ripple}} style={{minHeight:Math.max(shape.target,64),flexGrow:fullRow?1:undefined,flexShrink:1,flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:8,opacity:disabled?.6:1}}>
    <Text style={[pulseText.amount,{color:colors.text,flexShrink:1,textAlign:'right'}]}>{text}</Text>
    <PulseIcon name={icon} size={18} color={colors.muted}/>
  </Pressable>;
}
