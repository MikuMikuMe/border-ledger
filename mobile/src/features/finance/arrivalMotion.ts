import {Easing,ReduceMotion,withTiming,type EntryAnimationsValues,type EntryExitAnimationFunction,type ExitAnimationsValues,type LayoutAnimationFunction,type LayoutAnimationsValues} from 'react-native-reanimated';
import {motion} from '../../../../shared/ui/pulse';

const curve=Easing.bezier(.2,0,0,1);
const span={duration:motion.exchange,easing:curve,reduceMotion:ReduceMotion.System};

/** A new row opens its space from 0 to its measured height and fades in. One calm movement. */
export const arriving: EntryExitAnimationFunction=(values: EntryAnimationsValues)=>({
  initialValues:{height:0,opacity:0},
  animations:{height:withTiming(values.targetHeight,span),opacity:withTiming(1,span)},
});

/** A gone row closes its space and fades out. */
export const leaving: EntryExitAnimationFunction=(values: ExitAnimationsValues)=>({
  initialValues:{height:values.currentHeight,opacity:1},
  animations:{height:withTiming(0,span),opacity:withTiming(0,span)},
});

/** A staying row glides to its new place; the rows below glide with the new row. */
export const gliding: LayoutAnimationFunction=(values: LayoutAnimationsValues)=>({
  initialValues:{originX:values.currentOriginX,originY:values.currentOriginY,width:values.currentWidth,height:values.currentHeight},
  animations:{
    originX:withTiming(values.targetOriginX,span),
    originY:withTiming(values.targetOriginY,span),
    width:withTiming(values.targetWidth,span),
    height:withTiming(values.targetHeight,span),
  },
});
