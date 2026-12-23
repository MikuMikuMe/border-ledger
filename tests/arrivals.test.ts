import {describe,expect,it} from 'vitest';
import {arrivalReason,newAlertsAnnouncement,newPaymentsAnnouncement,planArrivals,showWithLeaving,type ArrivalReason} from '../shared/arrivals';
import {localeTags} from '../shared/i18n/locales';

const row=(id:string,amount=100)=>({id,amount});
const rows=(amounts:Record<string,number>)=>({previous:Object.entries(amounts).map(([id,value])=>row(id,value))});
const same=(a:{amount:number},b:{amount:number})=>a.amount===b.amount;

describe('when a list change moves rows',()=>{
  it.each<ArrivalReason>(['initial','filter','search','period','page','load-more','return'])('never animates for %s, even with a new row',reason=>{
    const plan=planArrivals({...rows({a:1}),next:[row('new'),row('a')],reason});
    expect(plan.animate).toBe(false);
    expect(plan.entering).toEqual([]);
    expect(plan.exiting).toEqual([]);
    expect(plan.gliding).toEqual([]);
    expect(plan.announce).toBe(0);
  });
  it('opens a new row, closes a gone row and glides a row that got another place',()=>{
    const added=planArrivals({...rows({a:1,b:2}),next:[row('new'),row('a'),row('b')],reason:'refresh'});
    expect(added).toMatchObject({animate:true,arrive:['new'],entering:['new'],leave:[],exiting:[],gliding:[],announce:1});
    const gone=planArrivals({...rows({a:1,b:2}),next:[row('a')],reason:'refresh'});
    expect(gone).toMatchObject({animate:true,leave:['b'],exiting:['b'],entering:[],gliding:[]});
    const moved=planArrivals({...rows({a:1,b:2,c:3}),next:[row('b'),row('a'),row('c')],reason:'refresh'});
    expect(moved).toMatchObject({animate:true,arrive:[],leave:[],moved:['b','a'],gliding:['b','a'],entering:[]});
  });
  it('replaces a changed amount in a staying row without any movement',()=>{
    const plan=planArrivals({previous:[row('a',100),row('b',200)],next:[row('a',150),row('b',200)],reason:'refresh',same});
    expect(plan).toMatchObject({animate:false,arrive:[],leave:[],moved:[],changed:['a'],entering:[],exiting:[],gliding:[]});
  });
  it('names ids that arrive and leave at once',()=>{
    const plan=planArrivals({...rows({a:1,b:2}),next:[row('a'),row('c')],reason:'mutation'});
    expect(plan).toMatchObject({arrive:['c'],leave:['b'],stay:['a'],entering:['c'],exiting:['b'],animate:true,announce:1});
    expect(showWithLeaving([row('a'),row('b')],[row('a'),row('c')],['b']).map(item=>item.id)).toEqual(['a','b','c']);
  });
});

describe('when rules 5, 6, 7 and a second refresh hold the movement back',()=>{
  const refresh={...rows({a:1}),next:[row('new'),row('a')],reason:'refresh' as const};
  it('does not move what a scrolled person is reading, but still counts the new rows',()=>{
    const plan=planArrivals({...refresh,scrolled:true});
    expect(plan).toMatchObject({animate:false,entering:[],exiting:[],gliding:[],arrive:['new'],announce:1});
  });
  it('waits for a finger or a scroll to rest before the list changes',()=>{
    const plan=planArrivals({...refresh,resting:false});
    expect(plan).toMatchObject({defer:true,animate:false,entering:[],announce:0});
  });
  it('removes all movement under reduce motion and just shows the row',()=>{
    const plan=planArrivals({...refresh,reduceMotion:true});
    expect(plan).toMatchObject({defer:false,animate:false,entering:[],exiting:[],gliding:[],arrive:['new'],announce:1});
  });
  it('shows a second refresh during the first animation without a second one',()=>{
    const plan=planArrivals({previous:[row('new-1'),row('a')],next:[row('new-2'),row('new-1'),row('a')],reason:'refresh',animating:true});
    expect(plan).toMatchObject({animate:false,arrive:['new-2'],entering:[],announce:1});
  });
  it('animates at most the rows that are visible, even when 200 rows are new',()=>{
    const extra=Array.from({length:200},(_,index)=>row('n'+index));
    const next=[...extra,...rows({a:1}).previous!];
    const unseen=planArrivals({previous:rows({a:1}).previous,next,reason:'refresh',visible:()=>false});
    expect(unseen).toMatchObject({animate:false,entering:[],arrive:extra.map(item=>item.id)});
    const seen=planArrivals({previous:rows({a:1}).previous,next,reason:'refresh',visible:id=>['n0','n1','n2'].includes(id)});
    expect(seen.entering).toEqual(['n0','n1','n2']);
    expect(seen.animate).toBe(true);
  });
  it('never animates a row that arrives with another reason than refresh or a hand edit',()=>{
    const edit=planArrivals({...rows({}),next:[row('hand')],reason:'mutation'});
    expect(edit).toMatchObject({animate:true,entering:['hand'],announce:1});
  });
});

describe('a caller that cannot name the cause',()=>{
  it('classifies an append as load more, a new question as a view change and the rest as refresh',()=>{
    expect(arrivalReason(null,['a'],false)).toBe('initial');
    expect(arrivalReason(['a','b'],['a','b'],false)).toBe('refresh');
    expect(planArrivals({previous:[row('a')],next:[row('a')],reason:'refresh'}).animate).toBe(false);
    expect(arrivalReason(null,['a'],true)).toBe('filter');
    expect(arrivalReason(['a','b'],['a','b','c'],false)).toBe('load-more');
    expect(arrivalReason(['a','b'],['new','a','b'],false)).toBe('refresh');
    expect(arrivalReason(['a','b'],['a','c'],false)).toBe('refresh');
    expect(arrivalReason(['a','b'],['b','a'],true)).toBe('filter');
  });
});

describe('the screen reader count',()=>{
  it('speaks once, politely, in each of the six languages',()=>{
    expect(localeTags).toHaveLength(6);
    const one=localeTags.map(locale=>newPaymentsAnnouncement(locale,1));
    const two=localeTags.map(locale=>newPaymentsAnnouncement(locale,2));
    expect(one[0]).toBe('1 new payment');
    expect(two[0]).toBe('2 new payments');
    for(const value of [...one,...two])expect(value&&value.length).toBeGreaterThan(0);
    expect(new Set(two).size).toBe(6);
    expect(newPaymentsAnnouncement('en',0)).toBeNull();
  });
  it('speaks one alert count in each of the six languages too',()=>{
    const one=localeTags.map(locale=>newAlertsAnnouncement(locale,1));
    const two=localeTags.map(locale=>newAlertsAnnouncement(locale,2));
    expect(one[0]).toBe('1 new alert');
    expect(two[0]).toBe('2 new alerts');
    expect(new Set([...one,...two]).size).toBe(12);
    expect(newAlertsAnnouncement('en',0)).toBeNull();
  });
});
