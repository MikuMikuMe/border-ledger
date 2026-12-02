import { type MouseEvent, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { validDateRange } from '../domain/reporting';
import type { ReportWindow } from '../domain/types';

type WindowPickerProps = {
  windows: ReportWindow[];
  selectedWindow: ReportWindow;
  onPreset: (key: ReportWindow['key']) => void;
  onApply: (start: string, end: string) => void;
};

export function CustomWindowPicker({ windows, selectedWindow, onPreset, onApply }: WindowPickerProps) {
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

  return <div className="window-picker" role="group" aria-label="Reporting window">
    <button ref={trigger} type="button" className="period-trigger" aria-label={`Reporting period: ${selectedWindow.label}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={showPicker}>
      {selectedWindow.label}<ChevronDown size={16} aria-hidden="true" />
    </button>
    <dialog ref={dialog} id={id} className="period-dialog" aria-labelledby={`${id}-title`} onCancel={(event) => { event.preventDefault(); closePicker(); }}>
      <h2 id={`${id}-title`}>{editing ? 'Custom period' : 'Reporting period'}</h2>
      {editing ? <CustomPeriodForm selectedWindow={selectedWindow} onCancel={closePicker} onApply={(start, end) => {
        closePicker();
        onApply(start, end);
      }} /> : <div className="period-options">
        {windows.map((window) => <button key={window.key} type="button" aria-pressed={selectedWindow.key === window.key} onClick={() => { closePicker(); onPreset(window.key); }}>{window.label}</button>)}
        <button type="button" aria-pressed={selectedWindow.key === 'custom'} onClick={() => setEditing(true)}>Custom</button>
        <button type="button" className="period-cancel" onClick={closePicker}>Cancel</button>
      </div>}
    </dialog>
  </div>;
}

function CustomPeriodForm({ selectedWindow, onApply, onCancel }: Pick<WindowPickerProps, 'selectedWindow' | 'onApply'> & { onCancel(): void }) {
  const startInput = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState(selectedWindow.start);
  const [end, setEnd] = useState(selectedWindow.end);
  const valid = validDateRange(start, end);

  useEffect(() => { startInput.current?.focus(); }, []);

  return <form className="custom-window-form" onSubmit={(event) => {
    event.preventDefault();
    if (valid) onApply(start, end);
  }}>
    <label>Start date<input ref={startInput} type="date" value={start} onChange={(event) => setStart(event.target.value)} required /></label>
    <label>End date<input type="date" value={end} onChange={(event) => setEnd(event.target.value)} required /></label>
    {!valid && <p role="alert">Enter valid dates with the start on or before the end.</p>}
    <div className="period-actions"><button type="button" className="outline-button" onClick={onCancel}>Cancel</button><button type="submit" className="primary-button" disabled={!valid}>Apply range</button></div>
  </form>;
}


export function CustomChartNote({window, range}: {window: ReportWindow; range: 'daily' | 'weekly' | 'monthly'}) {
  if (window.key !== 'custom') return null;
  const note = range === 'daily' ? 'Daily chart shows up to the latest 12 dates with activity in this range.' : range === 'weekly' ? 'Bars split recorded activity dates into two groups.' : 'The bar shows the total for the selected range.';
  return <p className="report-chart-note">{note}</p>;
}
