const light = {
  background: '#F7F5EF',
  backdrop: '#EDEAE2',
  surface: '#FFFDF8',
  text: '#192722',
  muted: '#52605A',
  accent: '#245D4B',
  onAccent: '#FFFFFF',
  border: '#D9D5CB',
  inputBorder: '#868F85',
  selected: '#DCE8DF',
  secondary: '#E7EDE6',
  error: '#A83F3F',
  danger: '#F9E9E4',
  review: '#795318',
  chartTrack: '#868F85',
  ripple: '#245D4B29',
  scrim: '#12121480',
};

const dark = {
  background: '#201F21',
  backdrop: '#121214',
  surface: '#302D2C',
  text: '#F2ECE3',
  muted: '#B9B3AA',
  accent: '#ACCEB6',
  onAccent: '#17251C',
  border: '#403D40',
  inputBorder: '#827A78',
  selected: '#38483E',
  secondary: '#363B36',
  error: '#FFB4AB',
  danger: '#4A2F2B',
  review: '#EDC88D',
  chartTrack: '#827A78',
  ripple: '#FFFFFF29',
  scrim: '#121214B3',
};

export function palette(isDark: boolean) {
  return isDark ? dark : light;
}
