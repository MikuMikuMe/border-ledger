import {expect,it} from 'vitest';
import {homeCopy} from '../shared/i18n/pulse-home';

it.each([
  ['en','Dec 8–14'],['zh-Hans','12月8日至14日'],['zh-Hant','12月8日至14日'],
  ['ja','12月8日～14日'],['fr','8–14 déc.'],['es','8–14 dic'],
] as const)('shows one month and both inclusive days in the %s Pulse header',(locale,expected)=>{
  expect(homeCopy(locale).compactPeriod('2026-12-08','2026-12-14')).toBe(expected);
});

it('keeps the boundaries of a day, leap month, previous year and cross-year comparison unambiguous',()=>{
  const {compactPeriod}=homeCopy('en');
  expect(compactPeriod('2024-02-29','2024-02-29')).toBe('Feb 29');
  expect(compactPeriod('2024-02-29','2024-03-02')).toBe('Feb 29 – Mar 2');
  expect(compactPeriod('2025-12-29','2026-01-04')).toBe('Dec 29, 2025 – Jan 4, 2026');
  const january=homeCopy('en',{from:'2026-01-01',to:'2026-01-07'});
  expect(january.compactPeriod('2025-12-01','2025-12-07')).toBe('Dec 1–7, 2025');
});
