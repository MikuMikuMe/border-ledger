import React from 'react';
import {StyleSheet, View, useWindowDimensions} from 'react-native';
import {palette} from '../../components/ui/palette';
import {shape, space} from '../../../../shared/ui/pulse';
import type {HomeCopy} from '../../../../shared/i18n/pulse-home';

// The Pulse home reserves these spaces while spending loads, so the first paint
// already reads as the page that is coming. The real hero, comparison, chart,
// explanation and latest payments replace each block in place. The blocks stay
// still: no per-frame work on the first paint, and reduced motion needs no
// special case. TalkBack hears one busy progressbar; the blocks added below it
// are decorative and hidden from accessibility.
export function PulseHomeSkeleton({dark, copy}: {dark: boolean; copy: HomeCopy}) {
  const {width, height, fontScale} = useWindowDimensions();
  const p = palette(dark);
  const fill = p.selection;
  const chartHeight = height < 700 ? 96 : 150;
  return <View
    accessible
    accessibilityRole="progressbar"
    accessibilityLabel={copy.text('loading')}
    accessibilityState={{busy: true}}
    accessibilityLiveRegion="polite"
    testID="pulse-home-skeleton"
    style={styles.root}
  >
    <View importantForAccessibility="no-hide-descendants">
      <View style={[styles.block, {backgroundColor: fill, height: 56, width: Math.min(width * 0.72 - space.gutter, 352)}]}/>
      <View style={[styles.block, {backgroundColor: fill, height: 24, width: Math.min(width * 0.55 - space.gutter, 240)}]}/>
      <View style={[styles.block, {backgroundColor: fill, borderRadius: shape.control, height: chartHeight}]}/>
      <View style={[styles.block, {backgroundColor: fill, height: 40 * fontScale}]}/>
      <View style={[styles.block, {backgroundColor: fill, borderRadius: shape.sheet, height: 80}]}/>
      <View style={[styles.block, {backgroundColor: fill, height: 26, width: '55%'}]}/>
      {[0, 1, 2].map(index => <View key={index} style={[styles.row, {borderBottomColor: p.rule}]}>
        <View style={[styles.tile, {backgroundColor: fill}]}/>
        <View style={styles.lines}>
          <View style={[styles.block, {backgroundColor: fill, height: 24, width: index === 0 ? '80%' : '65%'}]}/>
          <View style={[styles.block, {backgroundColor: fill, height: 20, width: index === 0 ? '60%' : '50%'}]}/>
        </View>
        <View style={[styles.block, {backgroundColor: fill, height: 24, width: 72}]}/>
      </View>)}
      <View style={[styles.block, {backgroundColor: fill, height: 44 * fontScale, marginTop: space.section}]}/>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: {minHeight: 0},
  block: {borderRadius: shape.control, marginBottom: space.related},
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: space.inset, borderBottomWidth: 1,
  },
  tile: {width: shape.tileSize, height: shape.tileSize, borderRadius: shape.tile, flex: 0},
  lines: {flex: 1, flexBasis: 96, gap: space.grid},
});
