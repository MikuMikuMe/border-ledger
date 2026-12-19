import { useWebLanguage } from '../i18n/web-language';
import { type MouseEvent, useEffect, useId, useRef, useState } from 'react';
import { DateField } from './DateField';
import { ChevronDown } from 'lucide-react';
import { validDateRange } from '../domain/reporting';
import type { ReportWindow } from '../domain/types';

type WindowPickerProps = {
  triggerLabel?: string;
  windows: ReportWindow[];
  selectedWindow: ReportWindow;
  onPreset: (key: ReportWindow['key']) => void;
  onApply: (start: string, end: string) => void;
};

export function CustomWindowPicker({ windows, selectedWindow, onPreset, onApply, triggerLabel }: WindowPickerProps) {
  const { t } = useWebLanguage();
  const periodName = (window: ReportWindow) => t(({today: 'Today', week: 'This week', month: 'This month', custom: 'Custom'} as const)[window.key]);
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  function showPicker(event: MouseEvent<HTMLButtonElement>) {
    if (!dialog.current) return;
    const origin = event.currentTarget.getBoundingClientRect();
    dialog.current.style.setProperty('--picker-top', `${origin.bottom + 8}px`);
    dialog.current.style.setProperty('--picker-right', `${document.documentElement.clientWidth - origin.right}px`);
    dialog.current.showModal();
    setOpen(true);
  }

  function closePicker() {
    dialog.current?.close?.();
    setOpen(false);
    setEditing(false);
    trigger.current?.focus();
  }

  return <div className="window-picker" role="group" aria-label={t("Reporting window")}>
    <button ref={trigger} type="button" className="period-trigger" aria-label={t('Reporting period: {period}', {period: periodName(selectedWindow)})} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={showPicker}>
      {triggerLabel ?? periodName(selectedWindow)}<ChevronDown size={16} aria-hidden="true" />
    </button>
    <dialog ref={dialog} id={id} className="period-dialog" aria-labelledby={`${id}-title`} onCancel={(event) => { event.preventDefault(); closePicker(); }}>
      <h2 id={`${id}-title`}>{editing ? t('Custom period') : t('Reporting period')}</h2>
      {editing ? <CustomPeriodForm selectedWindow={selectedWindow} onCancel={closePicker} onApply={(start, end) => {
        closePicker();
        onApply(start, end);
      }} /> : <div className="period-options">
        {windows.map((window) => <button key={window.key} type="button" aria-pressed={selectedWindow.key === window.key} onClick={() => { closePicker(); onPreset(window.key); }}>{periodName(window)}</button>)}
        <button type="button" aria-pressed={selectedWindow.key === 'custom'} onClick={() => setEditing(true)}>{t("Custom")}</button>
        <button type="button" className="period-cancel" onClick={closePicker}>{t("Cancel")}</button>
      </div>}
    </dialog>
  </div>;
}

function CustomPeriodForm({ selectedWindow, onApply, onCancel }: Pick<WindowPickerProps, 'selectedWindow' | 'onApply'> & { onCancel(): void }) {
  const { t } = useWebLanguage();
  const startInput = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState(selectedWindow.start);
  const [end, setEnd] = useState(selectedWindow.end);
  const valid = validDateRange(start, end);

  useEffect(() => { startInput.current?.focus(); }, []);

  return <form className="custom-window-form" onSubmit={(event) => {
    event.preventDefault();
    if (valid) onApply(start, end);
  }}>
    <DateField label={t('Start date')} ref={startInput} value={start} onValueChange={setStart} required />
    <DateField label={t('End date')} value={end} onValueChange={setEnd} required />
    {!valid && <p role="alert">{t("Enter valid dates with the start on or before the end.")}</p>}
    <div className="period-actions"><button type="button" className="outline-button" onClick={onCancel}>{t("Cancel")}</button><button type="submit" className="primary-button" disabled={!valid}>{t("Apply range")}</button></div>
  </form>;
}


export function CustomChartNote({window, range}: {window: ReportWindow; range: 'daily' | 'weekly' | 'monthly'}) {
  const { t } = useWebLanguage();
  if (window.key !== 'custom') return null;
  const note = range === 'daily' ? 'Daily chart shows up to the latest 12 dates with activity in this range.' : range === 'weekly' ? 'Bars split recorded activity dates into two groups.' : 'The bar shows the total for the selected range.';
  return <p className="report-chart-note">{t(note)}</p>;
}
