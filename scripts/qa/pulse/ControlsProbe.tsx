import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../../src/styles.css';
import {installPulse} from '../../../src/theme';
import {DateField} from '../../../src/components/DateField';
import {ChartSelection,Money,PulseRow,PulseSheet,Status,ActionMenu} from '../../../src/components/PulseControls';

function Probe(){
  const [date,setDate]=useState('2026-11-01'),[month,setMonth]=useState('2026-11');
  const [draft,setDraft]=useState(date),[open,setOpen]=useState(false),[index,setIndex]=useState(0);
  const [previous,setPrevious]=useState<string|null>(null);
  const save=()=>{setPrevious(date);setDate(draft);setOpen(false);};
  const undo=()=>{if(previous)setDate(previous);setPrevious(null);};
  return <main style={{maxWidth:480,margin:'auto',padding:20}}>
    <h1 className="pulse-page">Refund</h1>
    <Money amount="−9,007,199,254,740.99" currency="CAD"/>
    <PulseRow label="Edit payment" onClick={()=>{setDraft(date);setOpen(true);}}>{date}</PulseRow>
    <Status message={previous?'Payment saved':''} undo={previous?{label:'Undo',onClick:undo}:undefined}/>
    <DateField type="month" label="Month" value={month} onValueChange={setMonth}/>
    <ChartSelection label="Spending" points={['Nov 1','Nov 2','Nov 3']} index={index} onSelect={setIndex}/>
    {open&&<PulseSheet label="Edit payment" onClose={()=>setOpen(false)}>
      <DateField label="Date" value={draft} onValueChange={setDraft}/>
      <button type="button" className="primary-button" onClick={save}>Save</button>
      <ActionMenu label="Actions" actions={[{label:'Cancel',onClick:()=>setOpen(false)}]}/>
    </PulseSheet>}
  </main>;
}
installPulse();
createRoot(document.getElementById('root')!).render(<Probe/>);
