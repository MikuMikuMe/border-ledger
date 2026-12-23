import type {EntryExitAnimationFunction,LayoutAnimationFunction} from 'react-native-reanimated';

type Component=any;
/** The Reanimated pieces the row lists use. Loaded lazily so non-Android test runners can inject a stand-in. */
export type ArrivalMotionModule={
  View: Component;
  FlatList: Component;
  Easing: {bezier(a:number,b:number,c:number,d:number):unknown;out(fn:unknown):unknown;quad:(value:number)=>number};
  ReduceMotion: {System: unknown};
  useSharedValue<T>(value: T): {value: T};
  useAnimatedStyle<T>(build: ()=>T): T;
  withTiming<T>(value: T,config: Record<string, unknown>): T;
  entering: EntryExitAnimationFunction;
  exiting: EntryExitAnimationFunction;
  gliding: LayoutAnimationFunction;
};

let installed: ArrivalMotionModule|null|undefined;

/** Installs the module used for row motion. Tests give a stand-in; the app loads Reanimated once. */
export function installArrivalMotion(module: ArrivalMotionModule|null){
  installed=module;
}

export function arrivalMotionModule(): ArrivalMotionModule|null {
  if(installed!==undefined)return installed;
  try {
    // Metro resolves Reanimated natively; Node tests cannot load its extensionless ESM imports.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const values=require('react-native-reanimated') as Record<string, any>;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const motion=require('./arrivalMotion') as {arriving:EntryExitAnimationFunction;leaving:EntryExitAnimationFunction;gliding:LayoutAnimationFunction};
    const Animated=values.default as Record<string, Component>;
    installed={
      View:Animated.View,
      FlatList:Animated.FlatList,
      Easing:{bezier:values.Easing.bezier,out:values.Easing.out,quad:values.Easing.quad},
      ReduceMotion:{System:values.ReduceMotion.System},
      useSharedValue:values.useSharedValue,
      useAnimatedStyle:values.useAnimatedStyle,
      withTiming:values.withTiming,
      entering:motion.arriving,
      exiting:motion.leaving,
      gliding:motion.gliding,
    };
  } catch {
    installed=null;
  }
  return installed;
}
