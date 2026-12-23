import {dark as night, light as day, type as roleScale} from '../shared/ui/pulse';
import {pulseText} from '../mobile/src/components/ui/typography';
import {describe, expect, it} from 'vitest';
import {palette} from '../mobile/src/components/ui/palette';

describe('Pulse role adapters', () => {
  it.each([
    {dark: false, canvas: '#F4FBF9', accent: '#00654E', comparison: '#7851BA', boundary: '#647F79'},
    {dark: true, canvas: '#091415', accent: '#6CF1C1', comparison: '#AD9BFA', boundary: '#71938E'},
  ] as const)('keeps the graph on the canvas and boundaries distinct from separators (dark=$dark)', ({dark, canvas, accent, comparison, boundary}) => {
    const colors = palette(dark);
    expect(colors).toMatchObject({background: canvas, chartField: canvas, accent, chartAccent: accent, comparison, inputBorder: boundary});
    expect(colors).toMatchObject(dark ? night : day);
    expect(colors.border).not.toBe(boundary);
  });

  it('selects exact named instances with scalable numeric styles for all roles', () => {
    for (const role of Object.keys(roleScale) as (keyof typeof roleScale)[]) {
      const {size, line, weight} = roleScale[role];
      expect(pulseText[role]).toEqual({
        fontFamily: 'Manrope-' + weight, fontSize: size,
        // A fixed line height can hide the last word of a short label, or cut the tail of a letter, on Android.
        ...(size > 20 && {lineHeight: line}),
        fontVariant: ['tabular-nums'],
      });
    }
  });
});
