import { expect, it } from 'vitest'
import { analysisPeriodLabel } from '../shared/spending-comparison'

it('shows both years for an English comparison crossing New Year', () => {
  const label = analysisPeriodLabel('2026-12-01', '2027-01-31')
  expect(label).toContain('2026')
  expect(label).toContain('2027')
})

it('formats a UTC period when the device lacks Intl.formatRange', () => {
  const prototype = Intl.DateTimeFormat.prototype
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'formatRange')
  try {
    Object.defineProperty(prototype, 'formatRange', { configurable: true, value: undefined })
    expect(analysisPeriodLabel('2026-11-01', '2026-11-30', 'ja')).toBe('2026年11月')
    expect(analysisPeriodLabel('2026-12-31', '2027-01-01', 'ja')).toBe('2026年12月31日 – 2027年1月1日')
  } finally {
    if (descriptor) Object.defineProperty(prototype, 'formatRange', descriptor)
    else Reflect.deleteProperty(prototype, 'formatRange')
  }
})
