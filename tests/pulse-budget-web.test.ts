// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,expect,it,vi} from 'vitest';
import {BudgetView} from '../src/components/BudgetView';
import {march,purchase,report} from './fixtures/pulse-chart';
import {ledgerSession,type LedgerApi} from '../src/domain/api';
import {useWorkspaceNavigation} from '../src/workspace-navigation';
import {RouteRefresh} from '../src/workspace-refresh';
import type {HomeNavigation} from '../shared/pulse-navigation';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const scope={...march,filters:{currency:null,category:'Travel'}};
const activity=[{id:'rail',date:'2026-03-08',category:'Travel',sourceCurrency:'CAD',sourceMinor:-35000,activityMinor:-35000,rate:null,rateDate:null}];
const expense={category:'Travel',assignedMinor:50000,openingMinor:2500,activityMinor:-35000,availableMinor:17500,targetMinor:null,suggestedMinor:null,missingTransactionIds:[]};
const settings={currency:'CAD',preferredMode:'envelope',revision:7};
const view={settings,summary:{month:'2026-03',cashMinor:55000,unassignedMinor:37500,categories:[expense]},balances:[],activity:[...activity,{...activity[0],id:'carried',date:'2026-02-28'}],currentMonth:'2026-03',asOf:'2026-03-09T16:00:00Z',startMonth:'2026-02'};
const ticket={id:'pass',merchant:'Cinema pass',direction:'expense',currency:'CAD',amountMinor:2000,enabled:true};

const calendar={
  plans:[ticket],
  occurrences:[{planId:'pass',date:'2026-03-12',status:'expected',candidateCount:0},{planId:'pass',date:'2026-03-19',status:'matched',candidateCount:1}],
};

function budgetProps(data:unknown=view,read=async()=>report(scope,[purchase('rail',35000)]),bills=calendar){
  const home={visible:true,identity:{userId:march.ownerId,ledgerId:march.ledgerId},ask:vi.fn()} as unknown as HomeNavigation;
  const api=(async(path:string)=>{
    if(path==='/api/budget')return {settings:(data as typeof view).settings,cash:[]};
    if(path.startsWith('/api/budget/view'))return data;
    if(path==='/api/categories')return {categories:[{name:'Travel',categoryId:'travel',archived:false,icon:{fallbackKey:'pump',choice:'manual',revision:2,assetId:null}}]};
    if(path==='/api/recurring-plans')return {plans:bills.plans};
    if(path.includes('/occurrences'))return {occurrences:bills.occurrences};
    return read();
  }) as LedgerApi;
  return {api,initialMonth:'2026-03',accounts:[],home,accountIds:[...march.accountIds],reportingTimezone:march.timeZone,through:march.to};
}

async function renderBudget(...args:Parameters<typeof budgetProps>){
  const node=document.createElement('div'),root=createRoot(node);
  const props=budgetProps(...args),{home}=props;
  const mount=async()=>act(async()=>root.render(createElement(BudgetView,{...props,home:{...home}})));
  await mount();
  const row=node.querySelector('details.budget-ledger-row')!;
  await act(async()=>row.querySelector('summary')!.click());
  const ask=()=>[...row.querySelectorAll('button')].find(b=>b.textContent==='Ask your ledger')!;
  return {node,row,ask,home,mount,close:()=>act(()=>root.unmount())};
}

it.each(['same','other owner','other ledger'])('restores a cached budget question only within its own session - %s',async identity=>{
  const props=budgetProps(),node=document.body.appendChild(document.createElement('div')),root=createRoot(node);
  const session=vi.spyOn(ledgerSession,'snapshot').mockReturnValue({...ledgerSession.snapshot(),identity:{...props.home.identity!,session:'test'}});
  function Workspace(){
    const {entry,navigate}=useWorkspaceNavigation();
    const home:HomeNavigation={...props.home,ask:(selection,evidence)=>navigate('analysis',{...evidence,selection})};
    return createElement('div',{id:'workspace',tabIndex:-1},entry.view==='budget'&&createElement(BudgetView,{...props,entry,home}));
  }
  try{
    history.replaceState(null,'','/app?view=budget');
    await act(async()=>root.render(createElement(Workspace)));
    await act(async()=>node.querySelector<HTMLElement>('.budget-ledger-row summary')!.click());
    const ask=()=>node.querySelector<HTMLButtonElement>('.budget-ledger-row button[aria-busy]')!;
    ask().focus();
    await act(async()=>ask().click());
    expect(history.state.view).toBe('analysis');
    if(identity==='other owner')props.home.identity={userId:'other',ledgerId:march.ledgerId};
    if(identity==='other ledger')props.home.identity={userId:march.ownerId,ledgerId:'other'};
    await act(async()=>{
      const changed=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}));
      history.back();
      await changed;
    });
    expect(ask().closest('details')?.open).toBe(identity==='same');
    expect(document.activeElement===ask()).toBe(identity==='same');
    if(identity!=='same')expect(document.activeElement?.id).toBe('workspace');
  }finally{
    act(()=>root.unmount());
    node.remove();
    session.mockRestore();
    history.replaceState(null,'','/');
  }
});

describe('Pulse Budget happy',()=>{
  it('checks a separate due bill on request and discards the scenario without a write',async()=>{
    const recent=async()=>report({...scope,from:'2025-12-01',lens:'with_provisional'},[purchase('rail',35000)]);
    const ui=await renderBudget(view,recent);
    try{
      const press=async(label:string)=>{
        const button=[...ui.row.querySelectorAll('button')].find(b=>b.textContent?.includes(label));
        expect(button,label).toBeDefined();
        await act(async()=>button!.click());
      };
      await press('Check the numbers');
      expect(ui.row.textContent).toContain('three complete months');
      // Plate-shaped narrative: whole sentences, month scope, verified totals.
      expect(ui.row.querySelector('.budget-guide-question')?.textContent).toBe('How much can I spend on Travel this month?');
      expect(ui.row.querySelector('.budget-guide-lede')?.textContent).toContain('350.00 CAD from Mar 2–8, 2026 is included in the 350.00 CAD you have spent in Travel this month.');
      expect(ui.row.querySelector('.budget-guide-lede')?.textContent).toContain('You have 175.00 CAD left in Travel this month. That includes 25.00 CAD carried over from earlier months. This month’s plan alone has 150.00 CAD left.');
      expect(ui.row.querySelector('.budget-guide-lede')?.textContent).toContain('Setting aside 20.00 CAD for Cinema pass due Mar 12 would leave 155.00 CAD in Travel this month.');
      expect(ui.row.querySelector('.budget-guide-accent')?.textContent).toBe('175.00 CAD');
      expect(ui.row.querySelector('.budget-progress-labels')?.textContent).toContain('CAD 350.00 spent');
      await press('Cinema pass');
      expect(ui.row.textContent).toContain('155.00 CAD');
      await press('Discard scenario');
      // Scenario box is gone; the plate reserve line remains as guidance only.
      expect(ui.row.querySelector('.budget-scenario')).toBeNull();
      expect(ui.row.textContent).toContain('150.00');
      expect(ui.home.ask).not.toHaveBeenCalled();
    }finally{ui.close();}
  });
  it('never calls money left when an earlier month already spent it',async()=>{
    const row={...expense,assignedMinor:10000,openingMinor:-8000,activityMinor:-2000,availableMinor:0};
    const spent=[{...activity[0],sourceMinor:-2000,activityMinor:-2000}];
    const ui=await renderBudget({...view,activity:spent,summary:{...view.summary,categories:[row]}},
      async()=>report({...scope,from:'2025-12-01',lens:'with_provisional'},[purchase('rail',2000)]));
    try{
      await act(async()=>[...ui.row.querySelectorAll('button')].find(button=>button.textContent==='Check the numbers')!.click());
      const lede=ui.row.querySelector('.budget-guide-lede')!.textContent;
      expect(lede).toContain('You have 0.00 CAD left in Travel this month. That includes -80.00 CAD carried over from earlier months. This month’s plan alone has 80.00 CAD left.');
      expect(lede).toContain('would put Travel 20.00 CAD over this month.');
      expect(ui.row.querySelector('.budget-guide-accent')?.textContent).toBe('0.00 CAD');
    }finally{ui.close();}
  });
  it('says how far over an envelope is instead of a negative amount left',async()=>{
    const row={...expense,assignedMinor:10000,openingMinor:-9000,activityMinor:-2000,availableMinor:-1000};
    const spent=[{...activity[0],sourceMinor:-2000,activityMinor:-2000}];
    const ui=await renderBudget({...view,activity:spent,summary:{...view.summary,categories:[row]}},
      async()=>report({...scope,from:'2025-12-01',lens:'with_provisional'},[purchase('rail',2000)]));
    try{
      await act(async()=>[...ui.row.querySelectorAll('button')].find(button=>button.textContent==='Check the numbers')!.click());
      expect(ui.row.querySelector('.budget-guide-lede')!.textContent).toContain('You are 10.00 CAD over in Travel this month. That includes -90.00 CAD carried over');
    }finally{ui.close();}
  });
  it('lists expected payments again after a refresh, without the one that was paid',async()=>{
    const bills={...calendar,occurrences:[...calendar.occurrences]};
    const node=document.createElement('div'),root=createRoot(node),scopeKey={};
    const base=budgetProps(view,undefined,bills);
    // A real reply is a new object every time.
    const props={...base,api:(async(path:string)=>structuredClone(await base.api(path))) as LedgerApi};
    const render=(revision:number)=>act(async()=>root.render(createElement(RouteRefresh.Provider,{value:{scope:scopeKey,revision,setReading:()=>{}}},createElement(BudgetView,props))));
    try{
      await render(0);
      expect(node.querySelector('.budget-expected')?.textContent).toContain('Cinema pass');
      bills.occurrences=[{...bills.occurrences[0],status:'matched',candidateCount:1}];
      await render(1);
      expect(node.querySelector('.budget-expected')).toBeNull();
    }finally{act(()=>root.unmount());}
  });
  it('separates March plan from carried funds and excludes already matched commitments',async()=>{
    const ui=await renderBudget();
    try{
      const hero=ui.node.querySelector('.budget-progress');
      expect(hero?.textContent).toContain('150.00');
      expect(hero?.textContent).toContain('22 days left');
      expect(ui.node.textContent?.match(/Cinema pass/g)).toHaveLength(1);
      expect(ui.row.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('pump');
      expect(ui.row.textContent).toContain('2026-03-08');
      expect(ui.row.textContent).not.toContain('2026-02-28');
      expect(ui.row.textContent).toContain('175.00');
      expect(ui.row.textContent).toContain('Left in the Travel plan');
      expect(ui.row.querySelector<HTMLDetailsElement>('details.budget-rules')?.open).toBe(false);
      await act(async()=>ui.ask().click());
      expect(ui.home.ask).toHaveBeenCalledWith(scope,{periodKey:'month',budgetMode:'envelope',budgetRevision:7});
    }finally{ui.close();}
  });
  it('names the shop of each counted payment, or the category from an older server',async()=>{
    const named=(id:string,merchant?:string)=>({...activity[0],id,merchant});
    const ui=await renderBudget({...view,activity:[named('rail','Night Train'),named('bus','City Bus'),named('old')]});
    try{
      const rows=[...ui.row.querySelectorAll('.budget-balance')].map(row=>[row.querySelector('strong')?.textContent,row.querySelector('p')?.textContent]);
      expect(ui.row.querySelector('.budget-balance > strong')?.textContent).toBe('−CAD\u00a0350.00');
      expect(rows).toEqual([['Night Train · 2026-03-08','Travel'],['City Bus · 2026-03-08','Travel'],['Travel · 2026-03-08','']]);
    }finally{ui.close();}
  });
  it('shows expense progress and matching transactions without treating income as expense',async()=>{
    const data={...view,mode:'tracking',settings:{...settings,preferredMode:'tracking'},plans:[],activity:[{...activity[0],kind:'expense'},{...activity[0],kind:'income',date:'2026-03-07',id:'pay'}],
      summary:{month:'2026-03',plannedIncomeMinor:80000,plannedExpenseMinor:50000,actualIncomeMinor:35000,actualExpenseMinor:35000,plannedSavingsMinor:30000,actualSavingsMinor:0,
        categories:[{direction:'expense',category:'Travel',plannedMinor:50000,actualMinor:35000,varianceMinor:15000,missingTransactionIds:[]}]}};
    const ui=await renderBudget(data);
    try{
      expect(ui.node.querySelector('.budget-progress')?.textContent).toContain('150.00');
      expect(ui.row.textContent).toContain('2026-03-08');
      expect(ui.row.textContent).not.toContain('2026-03-07');
      await act(async()=>ui.ask().click());
      expect(ui.home.ask).toHaveBeenCalledWith(scope,{periodKey:'month',budgetMode:'tracking',budgetRevision:7});
    }finally{ui.close();}
  });
});
describe('Pulse Budget failure',()=>{
  it('keeps currencies separate and treats bill names as literal text',async()=>{
    const merchant='<img src=x> 旅行';
    const recent=async()=>report({...scope,from:'2025-12-01',lens:'with_provisional'},[purchase('rail',35000)]);
    const plans=[{...ticket,merchant,currency:'CNY',amountMinor:8800}];
    const ui=await renderBudget(view,recent,{...calendar,plans});
    try{
      await act(async()=>ui.row.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      const guide=ui.row.querySelector('.budget-guide')!;
      expect(guide.textContent).toContain(merchant);
      expect(guide.textContent).toContain('88.00 CNY');
      expect(guide.textContent).not.toContain('Reserve a separate bill');
      expect(guide.querySelector('img')).toBeNull();
    }finally{ui.close();}
  });
  it('withdraws a reservation if the bill posts during the check',async()=>{
    const recent=async()=>report({...scope,from:'2025-12-01',lens:'with_provisional'},[purchase('rail',35000)]);
    const bills={...calendar,occurrences:[...calendar.occurrences]};
    const ui=await renderBudget(view,recent,bills);
    try{
      await act(async()=>ui.row.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      const reserve=ui.row.querySelector<HTMLButtonElement>('.budget-guide button')!;
      expect(reserve.textContent).toContain('Cinema pass');
      bills.occurrences[0]={...bills.occurrences[0],status:'matched',candidateCount:1};
      await act(async()=>reserve.click());
      expect(ui.row.querySelector('[role=alert]')?.textContent).toContain('Reopen this month');
      expect(ui.row.querySelector('.budget-scenario')).toBeNull();
    }finally{ui.close();}
  });
  it('withdraws a local scenario when the ledger identity changes',async()=>{
    const recent=async()=>report({...scope,from:'2025-12-01',lens:'with_provisional'},[purchase('rail',35000)]);
    const ui=await renderBudget(view,recent);
    try{
      const trigger=()=>ui.row.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
      await act(async()=>trigger().click());
      expect(ui.row.querySelector('.budget-guide')).not.toBeNull();
      ui.home.identity={userId:'other',ledgerId:'ledger-0'};
      await ui.mount();
      expect(ui.row.querySelector('.budget-guide')).toBeNull();
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    }finally{ui.close();}
  });
  it('announces mismatched payment evidence and allows retry without leaving the category',async()=>{
    let changed=true;
    const ui=await renderBudget(view,async()=>report(scope,[purchase(changed?'other':'rail',35000)]));
    try{
      await act(async()=>ui.ask().click());
      expect(ui.home.ask).not.toHaveBeenCalled();
      expect(ui.row.querySelector('[role=alert]')?.textContent).toContain('Could not verify');
      changed=false;
      await act(async()=>ui.ask().click());
      expect(ui.home.ask).toHaveBeenCalledTimes(1);
    }finally{ui.close();}
  });
  it('does not publish a pending category selection after the owner changes',async()=>{
    let finish!:()=>void;
    const ui=await renderBudget(view,()=>new Promise(resolve=>{finish=()=>resolve(report(scope,[purchase('rail',35000)]));}));
    try{
      expect(ui.ask()).toBeTruthy();
      await act(async()=>ui.ask().click());
      ui.home.identity={userId:'other',ledgerId:'ledger-0'};
      await ui.mount();
      await act(async()=>finish());
      expect(ui.home.ask).not.toHaveBeenCalled();
    }finally{ui.close();}
  });
  it('keeps the assignment visible when FX is missing and disables unversioned Ask',async()=>{
    const data={...view,settings:{currency:'CAD'},summary:{...view.summary,cashMinor:null,unassignedMinor:null,categories:[{...expense,activityMinor:null,availableMinor:null,missingTransactionIds:['rail']}]}};
    const ui=await renderBudget(data);
    try{
      const hero=ui.node.querySelector('.budget-progress');
      expect(hero?.textContent).toContain('Unavailable');
      expect(hero?.textContent).toContain('500.00');
      expect(ui.ask().disabled).toBe(true);
    }finally{ui.close();}
  });
});
