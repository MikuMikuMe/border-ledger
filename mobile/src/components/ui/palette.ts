import {dark, light} from '../../../../shared/ui/pulse';

function adapt(p: typeof light, dangerSurface: string, scrim: string) {
  return {
    ...p,
    background: p.canvas, backdrop: p.canvas, text: p.ink, selected: p.selection,
    secondary: p.selection, border: p.rule, inputBorder: p.boundary, review: p.attention,
    error: p.danger, dangerSurface, ripple: p.accent + '29', scrim,
    chartField: p.canvas, chartInk: p.ink, chartAccent: p.accent,
    chartFieldTrack: p.boundary, chartTrack: p.boundary,
  };
}

const day = adapt(light, '#FBE9EB', '#09141580');
const night = adapt(dark, '#42242B', '#091415B3');

export function palette(isDark: boolean) {
  return isDark ? night : day;
}
