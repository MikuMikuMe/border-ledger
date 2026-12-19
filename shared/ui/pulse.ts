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
export const focus = {width: 2, offset: 3};
export const motion = {select: 120, exchange: 200, settle: 180, reduced: 0};
