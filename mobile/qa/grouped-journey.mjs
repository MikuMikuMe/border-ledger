import assert from 'node:assert/strict';
import {seedLedger} from './seed.mjs';

function dateAt(reference, offset) {
  const date = new Date(reference + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0,10);
}

const displayDate = iso => new Date(iso+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
export const receiptDate = iso => new RegExp('^(?:'+displayDate(iso)+',|'+iso+'T)');
const rangeLabel = (date,first,last) => displayDate(dateAt(date,first))+' – '+displayDate(dateAt(date,last));

async function chooseRange({tap,search,dump,matches,capture}, label) {
  await tap(/^Choose chart range(?:,|$)/i,{swipes:6});
  const marker=new RegExp('^'+label+'(?:,|$)');
  const tree=dump();
  if(!matches(tree,marker)){
    const earlier=await search(/^Previous ranges$/i);
    assert.equal(earlier.enabled,'true','Target range missing from first page');
    await tap(/^Previous ranges$/i);
  }
  await search(marker,{swipes:3});capture('weekly-range-picker');
  await tap(marker);
}

async function openGroupedPeriod({tap,gesture,hideIme,search},start){
  await tap(/^Choose spending period(?:,|$)/i);
  await tap(/^Report window: Custom$/i);
  const field=/^Start date \(YYYY-MM-DD\)$/i;
  await tap(field,{editable:true});
  gesture('keyevent','KEYCODE_MOVE_END');
  gesture('keyevent',...Array(10).fill('KEYCODE_DEL'));
  gesture('text',start);await hideIme();
  assert.equal((await search(field,{editable:true})).text,start);
  await tap(/^Apply range$/i);await search(/^7-day totals$/i,{swipes:4});
}

function differentRecordedDay(entries,readouts){
  const choice=entries.map(node=>({node,parts:node['content-desc'].match(/^(\d{4}-\d{2}-\d{2}), CAD, ([\d,]+\.\d{2})(?:,|$)/)}))
    .find(({parts})=>parts && !readouts.some(readout=>readout.includes(parts[1]) || readout.endsWith(' '+parts[2])) && Number(parts[2].replaceAll(',',''))>0);
  assert(choice,'Require a different, nonzero daily CAD total');
  return choice;
}

export async function groupedJourney(ctx) {
  const {log,tap,search,dump,matches,nodes,capture,tapNode,pause,swipe,back}=ctx;
  const date=log.seed.date, start=dateAt(date,-50);
  await openGroupedPeriod(ctx,start);
  const initial=(await search(/^Selected day · /i,{swipes:3}))['content-desc'];
  const target=rangeLabel(date,-8,-2);
  if((await search(/^Choose chart range(?:,|$)/i))['content-desc'].includes(target)) {
    await chooseRange(ctx,rangeLabel(date,-15,-9));
  }
  await chooseRange(ctx,target);
  const chosen=await search(/^Choose chart range(?:,|$)/i);
  assert(chosen['content-desc'].includes(target),'Selected grouped range did not change');
  capture('weekly-chart');
  const selected=(await search(/^Selected day · /i))['content-desc'];
  await tap(/^Daily breakdown$/i);
  await search(/^\d{4}-\d{2}-\d{2}, CAD,/i);
  const choice=differentRecordedDay(nodes(dump()),[initial,selected]);
  capture('weekly-daily-breakdown');
  const [,selectedDate,amount]=choice.parts;
  tapNode(choice.node);await pause(400);
  const readout=new RegExp('^Selected day · '+selectedDate+', CAD '+amount.replace('.','\\.')+'$');
  for(let i=0;i<4&&!matches(dump(),readout);i++)swipe(true);
  await search(readout);capture('weekly-selected-day');
  const purchase=await search(/^Open activity:/i,{swipes:8});
  const label=purchase['content-desc'];
  const matched=seedLedger(log.rows,date).transactions.find(row=>row.currency==='CAD' && row.occurredAt.startsWith(selectedDate)
    && label.startsWith('Open activity: '+row.merchant+' · CAD') && label.includes((Number(row.signedMinorUnits)/100).toFixed(2)+' ·'));
  assert(matched,'Visible purchase must match the chosen day and currency');
  tapNode(purchase);await search(/^Activity detail$/i);await search(receiptDate(selectedDate));capture('weekly-purchase-detail');
  await back();await search(/^Open activity:/i);
  log.grouped={start,end:date,target,initial,selectedDate,amount,linkedId:matched.id,label};
}
