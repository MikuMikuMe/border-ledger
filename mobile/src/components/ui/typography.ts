import type {TextStyle} from 'react-native';
import {type as scale} from '../../../../shared/ui/pulse';

// Named instances avoid Android's regular/bold fallback for intermediate weights.
function face({size, line, weight}: typeof scale.body): TextStyle {
  return {
    fontFamily: 'Manrope-' + weight, fontSize: size, lineHeight: line,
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
