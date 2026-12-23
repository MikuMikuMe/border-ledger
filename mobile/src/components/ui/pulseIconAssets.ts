// Images from node scripts/qa/pulse/category-icon-assets.mjs --write
export const pulseIconAssets = {
  ask: require('../../../assets/icons/pulse-ask.png'),
  compare: require('../../../assets/icons/pulse-compare.png'),
  add: require('../../../assets/icons/pulse-add.png'),
  calendar: require('../../../assets/icons/pulse-calendar.png'),
  fields: require('../../../assets/icons/pulse-fields.png'),
  open: require('../../../assets/icons/pulse-open.png'),
  send: require('../../../assets/icons/pulse-send.png'),
  lock: require('../../../assets/icons/pulse-lock.png'),
  back: require('../../../assets/icons/pulse-back.png'),
  down: require('../../../assets/icons/pulse-down.png'),
  next: require('../../../assets/icons/pulse-next.png'),
  stop: require('../../../assets/icons/pulse-stop.png'),
  overview: require('../../../assets/icons/pulse-overview.png'),
  activity: require('../../../assets/icons/pulse-activity.png'),
  review: require('../../../assets/icons/pulse-review.png'),
  more: require('../../../assets/icons/pulse-more.png'),
  scan: require('../../../assets/icons/pulse-scan.png'),
} as const satisfies Record<string, number>;
export const pulseMarkAssets = {
  light: require('../../../assets/icons/pulse-mark-light.png'),
  dark: require('../../../assets/icons/pulse-mark-dark.png'),
} as const satisfies Record<string, number>;
