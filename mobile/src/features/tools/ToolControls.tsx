import React from 'react';
import {Pressable,Text,View} from 'react-native';
import {useRouteRefresh} from '../../components/ui/RouteRefresh';
import {palette} from '../../components/ui/palette';
import {Copy} from '../finance/FinanceViews';
import {reloading} from '../finance/model';
import type {ToolsController} from './ToolsController';

export type Props={dark:boolean;controller:ToolsController;operationId():string;onCapture?():void};
export const stack={gap:12,marginTop:18};
export const choices={flexDirection:'row' as const,flexWrap:'wrap' as const,gap:8};
export const blocked=(controller:ToolsController)=>controller.mutation.current().blocked||controller.mutation.current().status==='revision_conflict';
// A page with data on screen keeps its controls usable while the same data reloads.
export const ready=(state:{phase:string;data:unknown})=>state.phase==='ready'||reloading(state);

export function useToolsRefresh(controller:ToolsController,editing:boolean,read:()=>Promise<unknown>) {
 return useRouteRefresh(editing||blocked(controller)?undefined:read);
}

export function ToolSection({dark,title,children}: {dark:boolean;title:string;children:React.ReactNode}){
 return <View style={{paddingTop:16,borderTopWidth:1,borderColor:palette(dark).border,gap:12}}><Copy dark={dark} heading>{title}</Copy>{children}</View>;
}
export function ToolLabel({dark,children}:{dark:boolean;children:React.ReactNode}){
 return <Text style={{fontFamily:'Manrope-500',fontSize:14,lineHeight:21,color:palette(dark).muted}}>{children}</Text>;
}

export function Check({dark,label,checked,onPress,disabled=false}:{dark:boolean;label:string;checked:boolean;onPress():void;disabled?:boolean}){
 const colors=palette(dark);
 return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked,disabled}} disabled={disabled} onPress={onPress} android_ripple={{color:colors.ripple}} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:10,opacity:disabled?0.6:1}}><View accessibilityElementsHidden importantForAccessibility="no" style={{width:22,height:22,borderWidth:2,borderRadius:4,borderColor:colors.accent,backgroundColor:checked?colors.accent:'transparent',alignItems:'center',justifyContent:'center'}}>{checked?<View style={{width:11,height:6,borderLeftWidth:2,borderBottomWidth:2,borderColor:colors.onAccent,transform:[{rotate:'-45deg'}],marginTop:-2}}/>:null}</View><Text style={{color:colors.text,fontFamily:'Manrope-500',fontSize:15,flexShrink:1}}>{label}</Text></Pressable>;
}
