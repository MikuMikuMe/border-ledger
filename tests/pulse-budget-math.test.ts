import {describe,expect,it} from 'vitest';
import {budgetPeriod,categoryProgress,commitments} from '../shared/budget-pulse';
import {budgetCopy} from '../shared/budget-pulse-copy';
import {localeTags} from '../shared/i18n/locales';

const category={category:'Books',openingMinor:2500,assignedMinor:10000,activityMinor:-12000,
  availableMinor:500,targetMinor:null,suggestedMinor:null,missingTransactionIds:[]};
const february=budgetPeriod('2028-02','2028-02-28');
const bill={id:'lease',merchant:'Office',direction:'expense',enabled:true,currency:'CNY',amountMinor:'8800'};
const due={planId:'lease',status:'expected',candidateCount:0,date:'2028-02-29'};

describe('Monthly budget evidence',()=>{
  it('keeps overages signed even when carryover covers them',()=>{
    expect(categoryProgress(category)).toEqual({planned:10000,spent:12000,remaining:-2000,percent:100});
  });
  it('handles a net refund, an unplanned payment and unsafe arithmetic',()=>{
    expect(categoryProgress({...category,activityMinor:125})).toMatchObject({remaining:10125,spent:-125,percent:0});
    expect(categoryProgress({...category,assignedMinor:0})).toMatchObject({remaining:-12000,percent:null});
    expect(categoryProgress({...category,assignedMinor:Number.MAX_SAFE_INTEGER,activityMinor:1}).remaining).toBeNull();
  });
  it('uses an inclusive accounting window and a calendar day count',()=>{
    expect(february).toMatchObject({from:'2028-02-01',through:'2028-02-28',last:'2028-02-29',days:1});
    expect(budgetPeriod('2028-02','2028-03-01')).toMatchObject({through:'2028-02-29',days:0});
    expect(budgetPeriod('2028-02','2028-01-01').days).toBeNull();
  });
  it('retains original currency only for outstanding, enabled, unmatched expenses',()=>{
    const plans=[bill,{...bill,id:'off',enabled:false},{...bill,id:'deposit',direction:'income'}];
    const rows=[due,{...due,date:'2028-02-27'},{...due,date:'2028-03-01'},{...due,candidateCount:1},
      {...due,planId:'off'},{...due,planId:'deposit'},{...due,status:'skipped'}];
    expect(commitments(february,plans,rows)).toEqual([{id:'lease',date:due.date,merchant:'Office',currency:'CNY',amount:8800}]);
  });
  it('keeps an ambiguous calendar date out of the list of reservable bills',()=>{
    expect(()=>commitments(february,[bill],[{...due,date:'2028-02-28?'}])).toThrow();
  });
  it('refuses malformed recurring amounts and currencies',()=>{
    expect(()=>commitments(february,[{...bill,amountMinor:'4.3'}],[due])).toThrow();
    expect(()=>commitments(february,[{...bill,currency:'XXX'}],[due])).toThrow();
  });
  it.each(localeTags)('keeps literal category names and distinguishes scopes in %s',locale=>{
    const {heading,text}=budgetCopy(locale);
    const name='$& <b>旅行</b>';
    expect(heading(100,name)).toContain(name);
    expect(heading(-100,name)).not.toEqual(heading(100,name));
    expect(heading(100)).not.toContain(name);
    expect(text('rules')).toBeTruthy();
  });
});
