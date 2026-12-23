export const light = {
  canvas: '#F4FBF9', surface: '#FFFFFF', selection: '#DFF2EC',
  ink: '#092324', muted: '#43635F', accent: '#00654E', onAccent: '#FFFFFF',
  comparison: '#7851BA', attention: '#9D3B12', danger: '#B6293D',
  rule: '#C8DED8', boundary: '#647F79',
};

export const dark: typeof light = {
  canvas: '#091415', surface: '#112324', selection: '#183031',
  ink: '#F1FAF7', muted: '#A4BBB8', accent: '#6CF1C1', onAccent: '#05201B',
  comparison: '#AD9BFA', attention: '#FFBC8A', danger: '#FF939B',
  rule: '#24393A', boundary: '#71938E',
};

export const type = {
  hero: {size: 48, line: 56, weight: 670},
  page: {size: 28, line: 34, weight: 720},
  section: {size: 20, line: 26, weight: 700},
  body: {size: 16, line: 24, weight: 500},
  amount: {size: 16, line: 24, weight: 650},
  support: {size: 14, line: 20, weight: 500},
};

export const space = {grid: 4, related: 8, inset: 16, gutter: 20, section: 24, group: 32};
export const shape = {control: 12, tile: 14, sheet: 20, tileSize: 44, target: 48};
export const icon = {size: 22, grid: 24, stroke: 1.85};
// The Shift mark: three lines, top to bottom, each with its colour from left to right.
export const pulseMark = {
  paths: ['M1.32 11.18C1.47 11.2 1.65 11.18 1.8 11.18C2.24 11.18 2.68 11.18 3.12 11.17C4.05 11.15 4.96 11.08 5.86 10.86C7.94 10.36 9.78 9.21 11.58 8.1C13.31 7.03 15.07 5.95 17.04 5.35C18.79 4.82 20.36 4.79 22.16 4.79C22.26 4.79 22.7 4.82 22.76 4.79C22.92 4.73 22.93 4.71 23 4.55C23.02 4.49 23 3.94 23 3.83C23 3.55 23 3.27 23 2.99C23 2.8 23.03 2.57 22.98 2.39C22.81 1.79 22.27 1.88 21.78 1.88C18.69 1.88 15.61 1.88 12.52 1.88C11.56 1.88 10.6 1.88 9.63 1.88C9.03 1.88 8.43 1.86 7.83 1.91C4.17 2.22 1.28 5.2 1.02 8.84C0.98 9.32 1 9.81 1 10.29C1 10.42 0.97 10.91 1.03 11.01C1.1 11.14 1.18 11.15 1.32 11.18Z',
  'M1.32 17.34C1.47 17.36 1.64 17.34 1.8 17.34C2.24 17.34 2.68 17.34 3.12 17.33C4.08 17.31 5.04 17.23 5.97 16.99C7.96 16.49 9.73 15.4 11.46 14.33C13.23 13.24 15.01 12.13 17.01 11.52C18.75 10.98 20.32 10.96 22.12 10.96C23.11 10.96 23 11.01 23 10.03C23 9.11 23 8.19 23 7.27C23 7.18 23.02 6.73 22.99 6.67C22.92 6.51 22.9 6.51 22.74 6.45C22.68 6.42 22.13 6.45 22.02 6.45C20.86 6.44 19.7 6.44 18.55 6.67C16.13 7.14 14.05 8.52 11.98 9.79C10.21 10.88 8.39 11.93 6.35 12.44C4.86 12.81 3.35 12.82 1.82 12.82C1.73 12.82 1.28 12.8 1.22 12.83C1.06 12.91 1.06 12.93 1 13.09C0.98 13.15 1 13.7 1 13.81C1 14.69 1 15.57 1 16.45C1 16.58 0.97 17.07 1.03 17.17C1.1 17.3 1.18 17.31 1.32 17.34Z',
  'M1 19.3C0.98 19.45 1 19.63 1 19.78C1 20.18 1 20.58 1 20.99C1 21.16 0.97 21.41 1.01 21.59C1.17 22.2 1.69 22.12 2.19 22.12C5.28 22.12 8.36 22.12 11.44 22.12C12.41 22.12 13.37 22.12 14.33 22.12C14.93 22.12 15.53 22.14 16.13 22.09C19.79 21.8 22.7 18.85 22.98 15.2C23.02 14.6 23 14 23 13.4C23 13.29 23.03 12.88 22.98 12.8C22.9 12.64 22.87 12.65 22.71 12.61C22.64 12.58 22.1 12.6 21.99 12.61C20.83 12.61 19.66 12.61 18.52 12.83C16.14 13.31 14.08 14.66 12.04 15.91C10.24 17.02 8.38 18.1 6.31 18.61C4.85 18.97 3.37 18.98 1.89 18.98C1.75 18.98 1.27 18.95 1.17 19.01C1.04 19.09 1.02 19.16 1 19.3Z'],
  light: [['#3D9BF5', '#7CCBFF'], ['#2FB4E0', '#15BD8A'], ['#0F8F76', '#063B32']],
  dark: [['#4FA8FF', '#A9E4FF'], ['#58C8F7', '#5EF0B8'], ['#8DF7D0', '#FFFFFF']],
} as const;
// Android draws these from generated images. A Skia canvas per icon is rebuilt on every tab change.
export const pulseIcons = {
  ask: {path: 'M3 12A7 7 0 1 1 6 15L2 16Z', grid: 18, stroke: 1.6},
  compare: {path: 'M2 19V15 M7 19V11 M12 19V14 M17 19V8 M2 10L7 5L12 9L20 2 M15 2H20V7', grid: 22, stroke: 1.85},
  add: {path: 'M5 12H19 M12 5V19', grid: 24, stroke: 1.85},
  calendar: {path: 'M5 3H19A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3Z M8 2V5 M16 2V5 M3 9H21 M8 13H8.01 M12 13H12.01 M16 13H16.01 M8 17H8.01 M12 17H12.01 M16 17H16.01', grid: 24, stroke: 1.85},
  fields: {path: 'M10 5H3 M12 19H3 M14 3V7 M16 17V21 M21 12H12 M21 19H16 M21 5H14 M8 10V14 M8 12H3', grid: 24, stroke: 1.85},
  open: {path: 'M7 7H17V17 M7 17L17 7', grid: 24, stroke: 1.85},
  send: {path: 'M5 12L12 5L19 12 M12 19V5', grid: 24, stroke: 1.85},
  lock: {path: 'M5 10H19A2 2 0 0 1 21 12V20A2 2 0 0 1 19 22H5A2 2 0 0 1 3 20V12A2 2 0 0 1 5 10Z M7 10V7A5 5 0 0 1 17 7V10 M12 16H12.01', grid: 24, stroke: 1.85},
  back: {path: 'M12 19L5 12L12 5 M19 12H5', grid: 24, stroke: 1.85},
  down: {path: 'M6 9L12 15L18 9', grid: 24, stroke: 1.85},
  next: {path: 'M9 18L15 12L9 6', grid: 24, stroke: 1.85},
  stop: {path: 'M8 6H16A2 2 0 0 1 18 8V16A2 2 0 0 1 16 18H8A2 2 0 0 1 6 16V8A2 2 0 0 1 8 6Z', grid: 24, stroke: 1.85},
  overview: {path: 'M3 3V19A2 2 0 0 0 5 21H21 M19 9L14 14L10 10L7 13', grid: 24, stroke: 1.85},
  activity: {path: 'M3 5H3.01 M3 12H3.01 M3 19H3.01 M8 5H21 M8 12H21 M8 19H21', grid: 24, stroke: 1.85},
  review: {path: 'M12.83 2.18A2 2 0 0 0 11.17 2.18L2.6 6.08A1 1 0 0 0 2.6 7.91L11.18 11.82A2 2 0 0 0 12.84 11.82L21.42 7.92A1 1 0 0 0 21.42 6.09Z M2 12A1 1 0 0 0 2.58 12.91L11.18 16.82A2 2 0 0 0 12.83 16.82L21.41 12.92A1 1 0 0 0 22 12 M2 17A1 1 0 0 0 2.58 17.91L11.18 21.82A2 2 0 0 0 12.83 21.82L21.41 17.92A1 1 0 0 0 22 17', grid: 24, stroke: 1.85},
  more: {path: 'M5 3H19A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3Z M3 12H21 M12 3V21', grid: 24, stroke: 1.85},
  scan: {path: 'M3 7V5A2 2 0 0 1 5 3H7 M17 3H19A2 2 0 0 1 21 5V7 M21 17V19A2 2 0 0 1 19 21H17 M7 21H5A2 2 0 0 1 3 19V17 M7 8H15 M7 12H17 M7 16H13', grid: 24, stroke: 1.85},
} as const;
export const focus = {width: 2, offset: 3};
export const motion = {select: 120, exchange: 200, settle: 180, reduced: 0};
