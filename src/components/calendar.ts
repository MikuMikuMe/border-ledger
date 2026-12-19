export type CalendarKind = 'date' | 'month';
export type CalendarValue = `${number}-${number}` | `${number}-${number}-${number}`;
export type CalendarBounds = { min: CalendarValue; max: CalendarValue };
type CivilDay = { year: number; month: number; day: number };
type CivilPeriod = Omit<CivilDay, 'day'> & { day?: number };

const limits = { date: ['0001-01-01', '9999-12-31'], month: ['0001-01', '9999-12'] } as const;
const patterns = { date: /^\d{4}-\d{2}-\d{2}$/, month: /^\d{4}-\d{2}$/ };


export function readCalendarValue(kind: CalendarKind, value: string | number | undefined): CalendarValue | undefined {
  if (typeof value !== 'string' || !patterns[kind].test(value)) return;
  const civil = value as CalendarValue;
  const parts = calendarParts(civil);
  if (!parts.year) return;
  if (parts.month < 1 || parts.month > 12) return;
  if (parts.day >= 1 && parts.day <= calendarMonthSize(parts)) return civil;
}

export function calendarParts(value: CalendarValue) {
  const [year, month, day = 1] = value.split('-').map(Number);
  return { year, month, day };
}

export function localCalendarDate(kind: CalendarKind) {
  const now = new Date();
  return calendarValue({ year: now.getFullYear(), month: now.getMonth() + 1, day: kind === 'date' ? now.getDate() : undefined });
}

export function calendarValue({ year, month, day }: CivilPeriod): CalendarValue {
  const prefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  return (day === undefined ? prefix : `${prefix}-${String(day).padStart(2, '0')}`) as CalendarValue;
}

export function calendarMonth(value: CalendarValue) {
  const { year, month } = calendarParts(value);
  return calendarValue({ year, month });
}

export function calendarBounds(kind: CalendarKind, bounds: { min?: string | number; max?: string | number }): CalendarBounds {
  const [first, last] = limits[kind];
  return { min: readCalendarValue(kind, bounds.min) ?? first, max: readCalendarValue(kind, bounds.max) ?? last };
}

export function withinCalendarBounds(value: CalendarValue, { min, max }: CalendarBounds) {
  return value >= min && value <= max;
}

export function clampCalendarValue(value: CalendarValue, { min, max }: CalendarBounds) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function civilDate({ year, month, day }: CivilDay) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

export function calendarLabels(locale: string) {
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
  const monthLong = format({ month: 'long' }), monthShort = format({ month: 'short' });
  const weekdayLong = format({ weekday: 'long' }), weekdayShort = format({ weekday: 'short' });
  const longDay = format({ weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const monthYear = format({ month: 'long', year: 'numeric' });
  return {
    months: Array.from({ length: 12 }, (_, i) => {
      const date = civilDate({ year: 2023, month: i + 1, day: 1 });
      return { long: monthLong.format(date), short: monthShort.format(date) };
    }),
    weekdays: Array.from({ length: 7 }, (_, i) => {
      const date = civilDate({ year: 2023, month: 1, day: i + 1 }); // 1 January 2023 was Sunday.
      return { long: weekdayLong.format(date), short: weekdayShort.format(date) };
    }),
    day: (day: CivilDay) => longDay.format(civilDate(day)),
    month: (year: number, month: number) => monthYear.format(civilDate({ year, month, day: 1 })),
  };
}

export function calendarWeekDay(value: CalendarValue) {
  return civilDate(calendarParts(value)).getUTCDay();
}

function calendarMonthSize({ year, month }: Omit<CivilDay, 'day'>) {
  return civilDate({ year, month: month + 1, day: 0 }).getUTCDate();
}

export function shiftCalendarDays(value: CalendarValue, days: number) {
  const { year, month, day } = calendarParts(value);
  const shifted = civilDate({ year, month, day: day + days });
  const shiftedYear = shifted.getUTCFullYear();
  if (shiftedYear < 1) return limits.date[0];
  if (shiftedYear > 9999) return limits.date[1];
  return calendarValue({ year: shiftedYear, month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() });
}

export function shiftCalendarMonths(value: CalendarValue, months: number, kind: CalendarKind) {
  const { year, month, day } = calendarParts(value);
  const next = civilDate({ year, month: month + months, day: 1 });
  const nextYear = next.getUTCFullYear();
  if (nextYear < 1) return limits[kind][0];
  if (nextYear > 9999) return limits[kind][1];
  const nextMonth = next.getUTCMonth() + 1;
  const period = { year: nextYear, month: nextMonth };
  return calendarValue({ ...period, day: kind === 'date' ? Math.min(day, calendarMonthSize(period)) : undefined });
}

export function calendarWeeks({ year, month }: Omit<CivilDay, 'day'>) {
  const offset = calendarWeekDay(calendarValue({ year, month, day: 1 }));
  const size = calendarMonthSize({ year, month });
  return Array.from({ length: Math.ceil((offset + size) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const day = week * 7 + weekday - offset + 1;
      return day > 0 && day <= size ? day : null;
    }),
  );
}
