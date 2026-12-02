import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  type CalendarBounds, type CalendarKind, type CalendarValue, calendarBounds, calendarDayLabel, calendarMonth, calendarParts, calendarValue, calendarWeekDay, calendarWeeks,
  clampCalendarValue, localCalendarDate, monthNames, readCalendarValue, shiftCalendarDays, shiftCalendarMonths, weekDays,
  withinCalendarBounds,
} from './calendar';

type PickerProps = {
  id: string;
  name: string;
  kind: CalendarKind;
  value: string;
  min?: string | number;
  max?: string | number;
  anchor: { top: number; right: number };
  onClose(): void;
  onSelect(value: string): void;
};

type GridProps = CalendarBounds & {
  cursor: CalendarValue;
  value: string;
  today: CalendarValue;
  onSelect(value: CalendarValue): void;
  onKeyDown(event: KeyboardEvent<HTMLElement>): void;
};

const dayOffsets = new Map([['ArrowLeft', -1], ['ArrowRight', 1], ['ArrowUp', -7], ['ArrowDown', 7]]);
const monthOffsets = new Map([['ArrowLeft', -1], ['ArrowRight', 1], ['ArrowUp', -3], ['ArrowDown', 3]]);
const pageOffsets = new Map([['PageUp', -1], ['PageDown', 1]]);
const periodControls = {
  date: { length: 7, unit: 'month', step: 1, className: 'calendar-controls', today: 'Today' },
  month: { length: 4, unit: 'year', step: 12, className: 'calendar-controls calendar-year-controls', today: 'This month' },
} as const;
const focusCalendarOption = (dialog: HTMLDialogElement | null) => dialog?.querySelector<HTMLButtonElement>('.calendar-option[tabindex="0"]')?.focus();

function moveDay(key: string, date: CalendarValue) {
  const offset = dayOffsets.get(key);
  if (offset !== undefined) return shiftCalendarDays(date, offset);
  if (key === 'Home') return shiftCalendarDays(date, -calendarWeekDay(date));
  if (key === 'End') return shiftCalendarDays(date, 6 - calendarWeekDay(date));
}

function moveMonth(key: string, date: CalendarValue) {
  const offset = monthOffsets.get(key);
  if (offset !== undefined) return shiftCalendarMonths(date, offset, 'month');
  if (key === 'Home') return calendarValue({ year: calendarParts(date).year, month: 1 });
  if (key === 'End') return calendarValue({ year: calendarParts(date).year, month: 12 });
}

function calendarMove(event: KeyboardEvent<HTMLElement>, kind: CalendarKind) {
  if (!(event.target instanceof HTMLButtonElement)) return;
  const date = readCalendarValue(kind, event.target.dataset.calendarValue);
  if (!date) return;
  const pages = pageOffsets.get(event.key);
  if (pages === undefined) return kind === 'date' ? moveDay(event.key, date) : moveMonth(event.key, date);
  return shiftCalendarMonths(date, pages * (kind === 'month' || event.shiftKey ? 12 : 1), kind);
}

function CalendarOption({ date, label, children, grid }: { date: CalendarValue; label: string; children: string | number; grid: GridProps }) {
  return <button className="calendar-option" type="button" data-calendar-value={date} tabIndex={date === grid.cursor ? 0 : -1}
    aria-label={label} aria-current={date === grid.today ? 'date' : undefined} aria-pressed={date === grid.value}
    disabled={!withinCalendarBounds(date, grid)} onClick={() => grid.onSelect(date)}>{children}</button>;
}

function CalendarDays({ grid }: { grid: GridProps }) {
  const { year, month } = calendarParts(grid.cursor);
  return <table className="calendar-grid" aria-label={`${monthNames[month - 1]} ${year}`} onKeyDown={grid.onKeyDown}>
    <thead><tr>{weekDays.map((day) => <th scope="col" key={day} abbr={day}>{day.slice(0, 2)}</th>)}</tr></thead>
    <tbody>{calendarWeeks({ year, month }).map((week, index) => <tr key={index}>{week.map((day, weekday) => {
      if (day === null) return <td key={weekday} />;
      const date = calendarValue({ year, month, day });
      const label = calendarDayLabel({ year, month, day });
      return <td key={weekday}><CalendarOption date={date} label={label} grid={grid}>{day}</CalendarOption></td>;
    })}</tr>)}</tbody>
  </table>;
}

function CalendarMonths({ grid }: { grid: GridProps }) {
  const { year } = calendarParts(grid.cursor);
  return <div className="calendar-months" role="group" aria-label={`Months of ${year}`} onKeyDown={grid.onKeyDown}>
    {monthNames.map((name, index) => <CalendarOption key={name} date={calendarValue({ year, month: index + 1 })} label={`${name} ${year}`} grid={grid}>{name.slice(0, 3)}</CalendarOption>)}
  </div>;
}

type CalendarControlsProps = CalendarBounds & { kind: CalendarKind; cursor: CalendarValue; onMove(months: number): void };

function CalendarYear({ year, min, max, onMove }: { year: number; min: number; max: number; onMove(months: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit(input: HTMLInputElement) {
    if (input.value && input.validity.valid) onMove((input.valueAsNumber - year) * 12);
    setDraft(null);
  }

  return <label>Year<input type="number" inputMode="numeric" min={min} max={max} value={draft ?? year}
    onChange={(event) => setDraft(event.currentTarget.value)} onBlur={(event) => commit(event.currentTarget)}
    onKeyDown={(event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      commit(event.currentTarget);
    }} /></label>;
}

function CalendarControls({ cursor, kind, min, max, onMove }: CalendarControlsProps) {
  const { year, month } = calendarParts(cursor);
  const { length, step, unit, className } = periodControls[kind];
  const position = cursor.slice(0, length);
  const minPeriod = min.slice(0, length);
  const maxPeriod = max.slice(0, length);
  const monthBounds = { min: calendarMonth(min), max: calendarMonth(max) };
  const minYear = calendarParts(min).year;
  const maxYear = calendarParts(max).year;
  return <div className={className}>
    <button type="button" className="calendar-control-button" aria-label={`Previous ${unit}`} disabled={position <= minPeriod} onClick={() => onMove(-step)}><ChevronLeft size={18} aria-hidden="true" /></button>
    {kind === 'date' && <label>Month<select value={month} onChange={(event) => onMove(Number(event.currentTarget.value) - month)}>
      {monthNames.map((name, index) => <option key={name} value={index + 1} disabled={!withinCalendarBounds(calendarValue({ year, month: index + 1 }), monthBounds)}>{name}</option>)}
    </select></label>}
    <CalendarYear year={year} min={minYear} max={maxYear} onMove={onMove} />
    <button type="button" className="calendar-control-button" aria-label={`Next ${unit}`} disabled={position >= maxPeriod} onClick={() => onMove(step)}><ChevronRight size={18} aria-hidden="true" /></button>
  </div>;
}

function useCalendarModal(anchor: PickerProps['anchor'], onClose: () => void) {
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.style.setProperty('--calendar-top', `${anchor.top}px`);
    modal.style.setProperty('--calendar-right', `${anchor.right}px`);
    modal.showModal?.();
    focusCalendarOption(modal);
    return () => { modal.close?.(); };
  }, [anchor.top, anchor.right]);

  function dismiss() {
    dialog.current?.close?.();
    onClose();
  }

  return { dialog, dismiss };
}

export function DatePickerDialog({ id, name, kind, value, min, max, anchor, onClose, onSelect }: PickerProps) {
  const { dialog, dismiss } = useCalendarModal(anchor, onClose);
  const focusCursor = useRef(false);
  const today = localCalendarDate(kind);
  const bounds = calendarBounds(kind, { min, max });
  const [cursor, setCursor] = useState(() => clampCalendarValue(readCalendarValue(kind, value) ?? today, bounds));

  useLayoutEffect(() => {
    if (!focusCursor.current) return;
    focusCalendarOption(dialog.current);
    focusCursor.current = false;
  }, [cursor, dialog]);

  function move(next: CalendarValue, keyboard = false) {
    const bounded = clampCalendarValue(next, bounds);
    if (keyboard && bounded === cursor) focusCalendarOption(dialog.current);
    focusCursor.current = keyboard;
    setCursor(bounded);
  }

  const grid: GridProps = {
    ...bounds, cursor, today, value,
    onSelect: (date) => { dismiss(); onSelect(date); },
    onKeyDown: (event) => {
      const next = calendarMove(event, kind);
      if (!next) return;
      event.preventDefault();
      move(next, true);
    },
  };

  return <dialog ref={dialog} id={id} className="date-picker" aria-labelledby={`${id}-title`} onCancel={(event) => { event.preventDefault(); event.stopPropagation(); dismiss(); }}>
    <h2 id={`${id}-title`}>{name}</h2>
    <CalendarControls {...bounds} cursor={cursor} kind={kind} onMove={(months) => move(shiftCalendarMonths(cursor, months, kind))} />
    <p className="calendar-announcement" aria-live="polite">{monthNames[calendarParts(cursor).month - 1]} {calendarParts(cursor).year}</p>
    {kind === 'date' ? <CalendarDays grid={grid} /> : <CalendarMonths grid={grid} />}
    <div className="calendar-actions">
      <button className="calendar-control-button" type="button" disabled={!withinCalendarBounds(today, bounds)} onClick={() => move(today, true)}>{periodControls[kind].today}</button>
      <button className="calendar-control-button" type="button" onClick={dismiss}>Cancel</button>
    </div>
  </dialog>;
}
