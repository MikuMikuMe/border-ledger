import {seedLedger} from '../../../mobile/qa/seed.mjs';

function checksum(data) {
  const content=JSON.stringify(data);
  let hash=2166136261;
  for(let i=0;i<content.length;i++)hash=Math.imul(hash^content.charCodeAt(i),16777619);
  return (hash>>>0).toString(16).padStart(8,'0');
}

export function stressSeed(today) {
  const base=seedLedger(500,today);
  const names=['餐饮','Café','朝ごはん','주말','Weekend breakfast with family and friends in the neighbourhood'];
  const categories=base.categories.concat(names.map((name,index)=>({
    name,parent:names[index-1]??'Food',archived:false,restorable:false,position:base.categories.length+index,
  })));
  const transactions=Array.from({length:3001},(_,index)=>{
    const row=base.transactions[index%base.transactions.length];
    const date=new Date(today+'T16:00:00Z');
    date.setUTCDate(date.getUTCDate()-index%365);
    const occurredAt=date.toISOString();
    return {...row,id:'stress-'+index,occurredAt,rateDate:occurredAt.slice(0,10),
      category:index%17===0?names.at(-1):row.category};
  }).sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt));
  const data={categories,transactions,recurringDates:base.recurringDates};
  return {...data,id:checksum(data)};
}

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const log=mode=>console.info('PX_PORT '+mode);

export function faultPort(refresh,pause=wait,record=log,startupReads=1) {
  let count=1-startupReads;
  return async ()=>{
    const mode=['normal','delayed','offline','recovered'][count++]??'normal';
    record(mode);
    if(mode==='delayed')await pause(1200);
    if(mode==='offline')throw Error('Synthetic offline');
    return refresh();
  };
}
