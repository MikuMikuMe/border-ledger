function within(value: number, min: number, max: number) {
  return value >= min && value <= max;
}

const RFC3339_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-](\d{2}):(\d{2}))$/;

function validCalendarDate(year: number, month: number, day: number) {
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return within(month, 1, 12) && within(day, 1, daysInMonth[month - 1]);
}

function validClockTime(hour: number, minute: number, second: number) {
  return hour <= 23 && minute <= 59 && second <= 59;
}

export function parseRfc3339Instant(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = RFC3339_INSTANT.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, , offsetHour = '0', offsetMinute = '0'] = match;
  if (!validCalendarDate(Number(year), Number(month), Number(day))) return null;
  if (!validClockTime(Number(hour), Number(minute), Number(second))) return null;
  if (!validClockTime(Number(offsetHour), Number(offsetMinute), 0)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.valueOf()) ? parsed : null;
}

export function normalizeRfc3339Instant(value: string) {
  return parseRfc3339Instant(value)?.toISOString() ?? null;
}
