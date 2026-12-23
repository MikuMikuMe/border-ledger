import type {TextStyle} from 'react-native';
import {type as scale} from '../../../../shared/ui/pulse';

// Named instances avoid Android's regular/bold fallback for intermediate weights.
// Android can draw a short text wider than it measured when the line height is fixed, and then hides the last word.
// Up to section headings the font sets its own height, within 1.5 dp of the scale, so no tail is cut at large text. Larger sizes keep the tighter scale.
function face({size, line, weight}: typeof scale.body): TextStyle {
  return {
    fontFamily: 'Manrope-' + weight, fontSize: size, ...(size>20&&{lineHeight: line}),
    fontVariant: ['tabular-nums'],
  };
}

export const pulseText = {
  hero: face(scale.hero),
  page: face(scale.page),
  section: face(scale.section),
  body: face(scale.body),
  amount: face(scale.amount),
  support: face(scale.support),
};
