import { validDateRange } from '../src/domain/reporting';
const DAY_MS=86_400_000;
const utc=(date:string)=>Date.parse(`${date}T00:00:00Z`);
const isoDay=(millis:number)=>new Date(millis).toISOString().slice(0,10);
const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;


export type Grouping={
  unit:'day'|'week'|'month';
  count:number;
  index(date:string):number;
  bounds(index:number):{date:string;end:string};
};

function months(from:string,to:string):Grouping {
  const first=monthIndex(from);
  return {
    unit:'month',
    count:monthIndex(to)-first+1,
    index:date=>monthIndex(date)-first,
    bounds:index=>{
      const month=first+index;
      const start=`${String(Math.floor(month/12)).padStart(4,'0')}-${String(month%12+1).padStart(2,'0')}-01`;
      const last=new Date(`${start}T00:00:00Z`);
      last.setUTCMonth(last.getUTCMonth()+1,0);
      const end=isoDay(last.getTime());
      return {date:start<from?from:start,end:end>to?to:end};
    },
  };
}

function fixedDays(start:number,end:number,days:1|7):Grouping {
  const step=days*DAY_MS;
  return {
    unit:days===1?'day':'week',
    count:Math.floor((end-start)/step)+1,
    index:date=>Math.floor((utc(date)-start)/step),
    bounds:index=>{
      const date=start+index*step;
      return {date:isoDay(date),end:isoDay(Math.min(end,date+step-DAY_MS))};
    },
  };
}

export function homeBuckets(from:string,to:string,group:'daily'|'weekly'|'monthly',day=to){
  const buckets=group==='monthly'?months(from,to):fixedDays(utc(from),utc(to),group==='daily'?1:7);
  // Keep a quarter of daily data on one page without changing the requested unit.
  const size=Math.ceil(buckets.count/Math.ceil(buckets.count/93));
  const selected=day>=from&&day<=to?buckets.index(day):buckets.count-1;
  const start=Math.floor(selected/size)*size;
  return Array.from({length:Math.min(size,buckets.count-start)},(_,i)=>buckets.bounds(start+i));
}

export function spendingGrouping(from:string|null,to:string|null) {
  if(!from||!to)return null;
  if(!validDateRange(from,to))return null;
  const start=utc(from),end=utc(to);
  const days=(end-start)/DAY_MS+1;
  if(days<=31)return null;
  return days<=62?fixedDays(start,end,7):months(from,to);
}


type Period = Readonly<{from:string; to:string}>;
export type PeriodKey = 'today' | 'week' | 'month' | 'custom';

function previousMonthStart({from,to}:Period) {
  if (!from.endsWith('-01') || monthIndex(from) !== monthIndex(to)) return null;
  return utc(isoDay(utc(from) - DAY_MS).slice(0, 7) + '-01');
}

function priorStart(period:Period, key:PeriodKey) {
  const {from,to}=period;
  const start = utc(from);
  const elapsed = utc(to) - start;
  switch (key) {
    case 'today': return elapsed === 0 ? start - DAY_MS : null;
    case 'week': return elapsed < 7 * DAY_MS ? start - 7 * DAY_MS : null;
    case 'custom': return start - elapsed - DAY_MS;
    case 'month': return previousMonthStart(period);
  }
}

// These are accounting days in the selected zone. UTC arithmetic avoids 23/25-hour DST days.
export function previousChartPeriod(period:Period, key:PeriodKey):Period|null {
  const {from, to} = period;
  if (!validDateRange(from, to)) return null;
  const start = priorStart(period, key);
  if (start === null || start < utc('0001-01-01')) return null;
  const end = start + (utc(to) - utc(from));
  if (end >= utc(from)) return null;
  return {from:isoDay(start), to:isoDay(end)};
}

export function chartBuckets({from,to}:Period) {
  const grouping = spendingGrouping(from, to);
  if (!grouping) {
    const start = utc(from);
    return Array.from({length: (utc(to) - start) / DAY_MS + 1}, (_, index) => {
      const date = isoDay(start + index * DAY_MS);
      return {date, end:date};
    });
  }
  const stride = Math.ceil(grouping.count / 62);
  return Array.from({length: Math.ceil(grouping.count / stride)}, (_, index) => ({
    date: grouping.bounds(index * stride).date,
    end: grouping.bounds(Math.min((index + 1) * stride, grouping.count) - 1).end,
  }));
}
