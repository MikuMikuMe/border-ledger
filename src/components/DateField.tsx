import { useWebLanguage } from '../i18n/web-language';
import { type ComponentPropsWithRef, type KeyboardEvent, useId, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { DatePickerDialog } from './DatePickerDialog';
import type { CalendarKind } from './calendar';
import './date-picker.css';

type DateFieldProps = Omit<ComponentPropsWithRef<'input'>, 'type' | 'value' | 'onChange'> & {
  label: string;
  type?: CalendarKind;
  value: string;
  onValueChange(value: string): void;
};

function calendarShortcut(event: KeyboardEvent<HTMLInputElement>) {
  return !event.defaultPrevented && event.altKey && event.key === 'ArrowDown';
}

function useDatePickerTrigger() {
  const opener = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);

  function openPicker(element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    opener.current = element;
    setAnchor({ top: rect.bottom + 8, right: document.documentElement.clientWidth - rect.right });
  }

  function closePicker() {
    setAnchor(null);
    opener.current?.focus();
  }

  return { anchor, openPicker, closePicker };
}

export function DateField({ label, type = 'date', value, onValueChange, className = '', ...inputProps }: DateFieldProps) {
  const { t } = useWebLanguage();
  const id = useId();
  const { anchor, openPicker, closePicker } = useDatePickerTrigger();
  const name = inputProps['aria-label'] ?? label;
  const canOpen = !(inputProps.disabled || inputProps.readOnly);

  return <div className={`date-field ${className}`}>
    <label>{label}<input {...inputProps} type={type} value={value} onChange={(event) => onValueChange(event.currentTarget.value)} onKeyDown={(event) => {
      inputProps.onKeyDown?.(event);
      if (canOpen && calendarShortcut(event)) {
        event.preventDefault();
        openPicker(event.currentTarget);
      }
    }} /></label>
    <button type="button" className="date-trigger" aria-label={t('Choose {name}', { name })} aria-haspopup="dialog" aria-expanded={Boolean(anchor)} aria-controls={anchor ? id : undefined} disabled={!canOpen} onClick={(event) => openPicker(event.currentTarget)}>
      <CalendarDays size={18} aria-hidden="true" />
    </button>
    {anchor && <DatePickerDialog id={id} name={name} kind={type} value={value} min={inputProps.min} max={inputProps.max} anchor={anchor} onClose={closePicker} onSelect={onValueChange} />}
  </div>;
}
