import React from 'react';
import {StyleSheet, View, useWindowDimensions} from 'react-native';
import {palette} from '../../components/ui/palette';
import {shape, space, type as typeScale} from '../../../../shared/ui/pulse';
import {chartBlockHeight} from './HomeChart';
import type {HomeCopy} from '../../../../shared/i18n/pulse-home';

// While spending loads, the Pulse home reserves these shapes so the first paint
// already reads as the page that is coming. The real hero, comparison, chart,
// explanation and latest payments replace each block in place. The blocks stay
// still: no per-frame work on the first paint, and reduced motion needs no
// special case. TalkBack gets one polite announcement ("Loading spending…");
// every block below the container is decorative and hidden from accessibility.
// While the saved Chart/Quick look default settles (awaitingDefault), the mode
// is not known yet, so the chart-shaped reserve is a compromise: a saved Quick
// look can land taller and without an axis. That small settle is accepted
// rather than pretending the mode is known.
export function PulseHomeSkeleton({dark, copy}: {dark: boolean; copy: HomeCopy}) {
  const {width, height, fontScale} = useWindowDimensions();
  const p = palette(dark);
  // One fill recipe across platforms: the selection role deepened toward the
  // boundary role, so the blocks stay perceivable in the light theme too
  // (selection alone is ~1.1:1 on the light canvas). The web skeleton uses the
  // same color-mix in src/pulse-home.css.
  const fill = mix(p.selection, p.boundary, 0.65);
  const chartHeight = chartBlockHeight(height);
  const heroHeight = scaleHeight(typeScale.hero.line, fontScale, 112);
  const deltaHeight = scaleHeight(typeScale.body.line, fontScale, 48);
  const explanationHeight = scaleHeight(80, fontScale, 128);
  const headingHeight = scaleHeight(typeScale.section.line, fontScale, 40);
  return <View
    accessible
    accessibilityRole="text"
    accessibilityLabel={copy.text('loading')}
    accessibilityLiveRegion="polite"
    testID="pulse-home-skeleton"
    style={styles.root}
  >
    <View importantForAccessibility="no-hide-descendants">
      <View style={[styles.block, {backgroundColor: fill, height: heroHeight, width: Math.min(width * 0.72 - space.gutter, 352)}]}/>
      <View style={[styles.block, {backgroundColor: fill, height: deltaHeight, width: Math.min(width * 0.55 - space.gutter, 240)}]}/>
      <View style={[styles.block, {backgroundColor: fill, borderRadius: shape.control, height: chartHeight}]}/>
      <View style={[styles.block, {backgroundColor: fill, height: 40 * fontScale}]}/>
      <View style={[styles.block, {backgroundColor: fill, borderRadius: shape.sheet, height: explanationHeight}]}/>
      <View style={[styles.block, {backgroundColor: fill, height: headingHeight, width: '55%', marginTop: space.related}]}/>
      {[0, 1, 2].map(index => <View key={index} style={[styles.row, {borderBottomColor: p.rule}]}>
        <View style={[styles.tile, {backgroundColor: fill}]}/>
        <View style={styles.lines}>
          <View style={[styles.block, styles.line, {backgroundColor: fill, height: scaleHeight(typeScale.amount.line, fontScale, 48), width: index === 0 ? '80%' : '65%'}]}/>
          <View style={[styles.block, styles.line, {backgroundColor: fill, height: scaleHeight(typeScale.support.line, fontScale, 40), width: index === 0 ? '60%' : '50%'}]}/>
        </View>
        <View style={[styles.block, {backgroundColor: fill, height: scaleHeight(typeScale.amount.line, fontScale, 48), width: 72}]}/>
      </View>)}
    </View>
  </View>;
}

// Heights follow the type scale the way the real text does, so large system
// fonts do not land twice as tall as the placeholder. The cap keeps a short
// screen scrollable instead of reserving more than the page can show.
function scaleHeight(base: number, fontScale: number, cap: number) {
  return Math.min(Math.round(base * fontScale), cap);
}

function mix(a: string, b: string, share: number) {
  const channels = (hex: string) => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  const from = channels(a), to = channels(b);
  return '#' + from.map((value, index) => {
    const mixed = Math.round(value * (1 - share) + to[index] * share);
    return mixed.toString(16).padStart(2, '0');
  }).join('');
}

const styles = StyleSheet.create({
  root: {minHeight: 0},
  block: {borderRadius: shape.control, marginBottom: space.related},
  // Row total matches a real payment row: the two text lines (24 + 20 at
  // fontScale 1) plus the gap between them, inside 14dp top/bottom padding,
  // with the 44dp tile alongside. The 2dp trim on the padding pays for the gap
  // so three rows reserve the same height as three real rows.
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: space.inset - space.grid / 2, borderBottomWidth: 1,
  },
  tile: {width: shape.tileSize, height: shape.tileSize, borderRadius: shape.tile, flex: 0},
  lines: {flex: 1, flexBasis: 96, gap: space.grid},
  line: {marginBottom: 0},
});
