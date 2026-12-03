export type EventTimeBasis = 'notification_posted' | 'bank_transaction_date' | 'statement_posting_date' | 'unresolved';
export type EventTimePrecision = 'millisecond' | 'date' | 'unknown';

export interface EventTimeInput {
  mode: 'live' | 'historical';
  notificationPostedAt: string | null;
  individualTimestamp?: boolean;
  capturedAt?: string;
  bankDisplayedTime?: string | null;
  bankTransactionDate?: string | null;
  statementPostingDate?: string | null;
  reportingZone?: string;
}

export interface ResolvedEventTime {
  occurredAt: string | null;
  reportingDate: string | null;
  localDateTime: string | null;
  basis: EventTimeBasis;
  precision: EventTimePrecision;
  inferredYear: number | null;
  statementPostingDate: string | null;
}

function instantDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) throw new RangeError('A timestamp with a timezone is required.');
  if (!isGregorianDate(`${match[1]}-${match[2]}-${match[3]}`)) throw new RangeError('Invalid timestamp.');
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) throw new RangeError('Invalid timestamp.');
  return date;
}

function localParts(date: Date, zone: string): Record<string, string> {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}

function isGregorianDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= (daysInMonth[month - 1] ?? 0);
}

export function reportingDateForInstant(instant: string, zone: string): string {
  const parts = localParts(instantDate(instant), zone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function resolveNotificationTime(timestamp: string, zone: string): Omit<ResolvedEventTime, 'statementPostingDate'> {
  const date = instantDate(timestamp);
  const parts = localParts(date, zone);
  const reportingDate = `${parts.year}-${parts.month}-${parts.day}`;
  const fraction = date.getUTCMilliseconds();
  const seconds = parts.second === '00' && fraction === 0 ? '' : `:${parts.second}`;
  const millis = fraction ? `.${String(fraction).padStart(3, '0')}` : '';
  return { occurredAt: date.toISOString(), reportingDate, localDateTime: `${reportingDate} ${parts.hour}:${parts.minute}${seconds}${millis}`, basis: 'notification_posted', precision: 'millisecond', inferredYear: Number(parts.year) };
}

export function resolveEventTime(input: EventTimeInput): ResolvedEventTime {
  const statementPostingDate = input.statementPostingDate ?? null;
  const notification = input.individualTimestamp ? input.notificationPostedAt : null;
  if (input.mode === 'live' && notification) {
    return { statementPostingDate, ...resolveNotificationTime(notification, input.reportingZone ?? 'America/Toronto') };
  }
  if (input.mode === 'historical') return resolveHistoricalTime(input.bankTransactionDate, statementPostingDate);
  return unresolvedEventTime(statementPostingDate);
}

function resolveHistoricalTime(bankTransactionDate: EventTimeInput['bankTransactionDate'], statementPostingDate: string | null): ResolvedEventTime {
  const date = bankTransactionDate ?? statementPostingDate;
  if (!date || !isGregorianDate(date)) return unresolvedEventTime(statementPostingDate);
  const basis = bankTransactionDate ? 'bank_transaction_date' : 'statement_posting_date';
  return { statementPostingDate, occurredAt: null, reportingDate: date, localDateTime: null, basis, precision: 'date', inferredYear: null };
}

function unresolvedEventTime(statementPostingDate: string | null): ResolvedEventTime {
  return { statementPostingDate, occurredAt: null, reportingDate: null, localDateTime: null, basis: 'unresolved', precision: 'unknown', inferredYear: null };
}
