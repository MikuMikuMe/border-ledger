import {renderNativeList} from './helpers/render-native-list';
import {describe,expect,it,vi} from 'vitest';
const confirmDiscard=vi.hoisted(()=>vi.fn());
const focusModalHeading=vi.hoisted(()=>vi.fn());
const focusAndroidView=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Keyboard:{isVisible:()=>false,dismiss:vi.fn()},Animated:{Value:class{setValue(){}},View:'AnimatedView',timing:()=>({start(){},stop(){}})},FlatList:renderNativeList,RefreshControl:'RefreshControl',Image:'Image',NativeModules:{NativeAccessibilityFocus:{focus:focusAndroidView}},Platform:{OS:'android'},Alert:{alert:confirmDiscard},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:focusModalHeading},findNodeHandle:(node:{handle:number}|null)=>node?.handle??null,StyleSheet:{create:(v:unknown)=>v}}));
// Runtime import keeps RN ambient declarations out of the independent React 18 web typecheck.
const mobileLanguage=await import('../mobile/src/i18n/mobile-language');
const {translatorFor}=await import('../shared/i18n');
const viewModule='../mobile/src/features/finance/FinanceViews';
const {OverviewView,ActivityView}=await import(viewModule);
const motion=await import('../mobile/src/features/auth/presentationPolicy');
import {report,transaction} from './fixtures/mobile-finance';
import {React,create,act,render,text,modalText,ready,actions,press,openCustomRange} from './helpers/finance-views';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
// A CNY report in CAD whose conversion either covers a zero total or is missing.
function conversionOf(covered:boolean){
  return {
    ...report,
    currencyTotals:[{...report.currencyTotals[0],confirmedMinorUnits:covered?'0':'2000'}],
    reportingCurrency:'CAD',
    convertedTotals:{confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:covered?1:0,provisionalCount:0},
    convertedDailyTotals:covered?[{date:'2026-10-17',confirmedMinorUnits:'0',provisionalMinorUnits:'0'}]:[],
    fx:{...report.fx,complete:covered,unavailableSourceCurrencies:covered?[]:['CNY'],earliest:covered?report.fx.earliest:null,latest:covered?report.fx.latest:null},
  };
}
describe('native financial view fixtures and accessibility',()=>{
  it('renders full-window report totals, signed chart/table alternative and FX coverage',()=>{
    const tree=render(OverviewView,{...actions,dark:true,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    expect(tree.root.findAllByProps({accessibilityLabel:'Daily breakdown'})).not.toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'2026-10-16, CAD, -2.00'})).toHaveLength(0);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Daily breakdown')[0].props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'2026-10-16, CAD, -2.00'}).props.accessible).toBe(true);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report details')[0].props.onPress());
    expect(text(tree)).toContain('Purchase date');expect(text(tree)).toContain('Excluded from spending');
    act(()=>tree.root.findByType('Modal').props.onRequestClose());
    press(tree,'Choose spending period');
    const week=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report window: Week')[0];
    expect(week.props.accessibilityRole).toBe('radio');expect(week.props.style.minHeight).toBeGreaterThanOrEqual(48);
  });
  it('applies a custom range only after valid dates are entered',()=>{
    const onLens=vi.fn();
    const tree=render(OverviewView,{...actions,onLens,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    const start=tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'});
    const end=tree.root.findByProps({accessibilityLabel:'End date (YYYY-MM-DD)'});
    act(()=>{start.props.onChangeText('2026-02-30');end.props.onChangeText('2026-03-01');});
    expect(tree.root.findByProps({accessibilityLabel:'Apply range'}).props.disabled).toBe(true);
    act(()=>start.props.onChangeText('2026-02-28'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Apply range'}).props.onPress());
    expect(onLens).toHaveBeenCalledWith(expect.objectContaining({window:'Custom',startDate:'2026-02-28',endDate:'2026-03-01'}));
  });
  it('asks before discarding an edited custom date range',()=>{
    confirmDiscard.mockClear();
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    act(()=>tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'}).props.onChangeText('2026-09-01'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Custom date range'}).props.onPress());
    expect(confirmDiscard).toHaveBeenCalledTimes(1);
    expect(tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'}).props.value).toBe('2026-09-01');
  });
  it('opens on the committed start date and updates the range draft after day selection',()=>{
    const onLens=vi.fn();
    const tree=render(OverviewView,{...actions,onLens,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    press(tree,'Choose start date');
    expect(tree.root.findByProps({accessibilityLabel:'October 1, 2026'}).props.accessibilityState.checked).toBe(true);
    press(tree,'Previous month');
    press(tree,'September 15, 2026');
    expect(tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'}).props.value).toBe('2026-09-15');
    expect(onLens).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('preserves a typed date when the calendar is canceled after browsing',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    act(()=>tree.root.findByProps({accessibilityLabel:'End date (YYYY-MM-DD)'}).props.onChangeText('2026-10-20'));
    press(tree,'Choose end date');
    press(tree,'Next month');
    act(()=>tree.root.findAllByType('Modal').at(-1).props.onRequestClose());
    expect(tree.root.findByProps({accessibilityLabel:'End date (YYYY-MM-DD)'}).props.value).toBe('2026-10-20');
    act(()=>tree.unmount());
  });
  it('keeps reporting currency in Settings and leaves source filtering in Overview',()=>{
    const tree=render(OverviewView,{...actions,dark:true,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Reporting currency:')).length).toBe(0);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report filters')[0].props.onPress());
    expect(tree.root.findAll((n:any)=>n.type==='Modal')).toHaveLength(1);
    expect(tree.root.findByType('Modal').props.animationType).toBe('slide');
    expect(tree.root.findByType('Modal').findByType('KeyboardAvoidingView').props.behavior).toBe('padding');
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Source currency: All')).toHaveLength(1);
    expect(tree.root.findAll((n:any)=>n.type==='TextInput'&&n.props.accessibilityLabel==='Search reporting currency')).toHaveLength(0);
    act(()=>tree.root.findByType('Modal').props.onRequestClose());
    expect(tree.root.findAll((n:any)=>n.type==='Modal')).toHaveLength(0);
  });
  it('compares the dated prior period with one ISO code and a direction per amount',()=>{
    const previous={...report,from:'2026-09-14',to:'2026-09-30',currencyTotals:report.currencyTotals.map(total=>total.currency==='CAD'?{...total,confirmedMinorUnits:'2000'}:total)};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),previous:ready(previous),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    const copy=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
    expect(copy).toContain('Previous period');
    expect(copy).toContain('Sep 14, 2026 – Sep 30, 2026');
    expect(copy).toContain('CAD · 20.00 · 10.00 less');
    expect(text(tree)).not.toContain('Account coverage may differ');
    press(tree,'Report details');
    expect(text(tree)).toContain('Account coverage may differ');
    act(()=>tree.unmount());
  });
  it('removes filter panel motion when reduced motion is enabled',()=>{
    const {ReducedMotionContext}=motion;
    const props={...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']};
    let tree:any;act(()=>{tree=create(React.createElement(ReducedMotionContext.Provider,{value:true},React.createElement(OverviewView,props)));});
    act(()=>tree.root.findByProps({accessibilityLabel:'Report filters'}).props.onPress());
    expect(tree.root.findByType('Modal').props.animationType).toBe('none');
  });
  it('shows one converted hero before the trend and keeps methods in one scrollable dialog',()=>{
    const complete={...report,reportingCurrency:'CAD',convertedTotals:{confirmedMinorUnits:'1400',provisionalMinorUnits:'0',confirmedCount:3,provisionalCount:0},convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'1400',provisionalMinorUnits:'0'}],fx:{...report.fx,complete:true,unavailableSourceCurrencies:[],chineseBankBand:{eligible:true,currency:'CAD',baseMinorUnits:'400',lowerMinorUnits:'394',upperMinorUnits:'406',percentageBasisPoints:150}}};
    const tree=render(OverviewView,{...actions,dark:true,state:ready(complete),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    const landing=text(tree);
    expect(landing.indexOf('CAD 14.00')).toBeGreaterThan(landing.indexOf('Choose spending period'));
    expect(landing.indexOf('CAD 14.00')).toBeLessThan(landing.indexOf('Daily breakdown'));
    for(const detail of ['purchase_date','America/Toronto','Locked to purchase dates','Converted','Net spending','Chinese bank estimate band','Spending by source currency','Confirmed activity only','17 days']) expect(landing).not.toContain(detail);
    expect(tree.root.findAllByProps({accessibilityLabel:'CAD 14.00'})).toHaveLength(1);
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Refresh report')).toHaveLength(0);
    const help=tree.root.findByProps({accessibilityLabel:'Report details'});
    expect(help.findByType('Text').children).toEqual(['Report details']);
    expect(help.props.style.minHeight).toBeGreaterThanOrEqual(48);
    expect(help.props.style.minWidth).toBeGreaterThanOrEqual(48);
    act(()=>help.props.onPress());
    const dialog=tree.root.findByType('Modal');
    expect(dialog.findByType('ScrollView')).toBeTruthy();
    for(const detail of ['Purchase date','Frankfurter daily rates','Chinese bank estimate band','CAD 10.00','CNY 20.00','Confirmed activity only']) expect(text(tree)).toContain(detail);
    expect(modalText(tree)).toContain('3.94 – 4.06 CAD');
    expect(modalText(tree)).toContain('Estimate only · 1.5% · actual bank settlement may differ.');
    press(tree,'Close Report details');
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    expect(text(tree)).toBe(landing);
    act(()=>tree.unmount());
  });
  it.each(['Close','Back'])('focuses the dialog heading and restores the trigger after %s',closeWith=>{
    vi.useFakeTimers();
    focusModalHeading.mockClear();
    focusAndroidView.mockClear();
    const triggerHandle=101,headingHandle=102;
    const focusHandles=new Map([['Pressable Report details',triggerHandle],['Text Report details',headingHandle]]);
    let tree:any;
    try {
      const props={...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']};
      const createNodeMock=({type,props}:{type:string;props:{accessibilityLabel?:string;children?:string}})=>{
        const handle=focusHandles.get(`${type} ${props.accessibilityLabel??props.children}`);
        return handle===undefined?null:{handle};
      };
      act(()=>{tree=create(React.createElement(OverviewView,props),{createNodeMock});});
      press(tree,'Report details');
      const modal=tree.root.findByType('Modal');
      expect(modal.findByType('ScrollView').findAllByProps({accessibilityLabel:'Close Report details'})).toHaveLength(0);
      act(()=>modal.props.onShow());
      expect(focusModalHeading).toHaveBeenCalledExactlyOnceWith(headingHandle);
      if(closeWith==='Close')press(tree,'Close Report details');
      else act(()=>modal.props.onRequestClose());
      expect(tree.root.findAllByType('Modal')).toHaveLength(0);
      act(()=>vi.runOnlyPendingTimers());
      expect(focusAndroidView).toHaveBeenCalledExactlyOnceWith(triggerHandle);
    } finally {
      if(tree)act(()=>tree.unmount());
      vi.useRealTimers();
    }
  });
  it('starts at the highest spending day and updates the readout on selection',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).toContain('Highest day');
    expect(text(tree)).not.toContain('Selected day');
    const peak=tree.root.findByProps({accessibilityLabel:'Oct 17, 2026, CAD, 12.00, Highest day'});
    expect(peak.props.accessibilityState.selected).toBe(true);
    const day=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 16, 2026'))[0];
    expect(day.props.accessibilityRole).toBe('button');act(()=>day.props.onPress());
    expect(text(tree)).toContain('Selected day');expect(day.props.accessibilityState.selected).toBe(true);
    act(()=>peak.props.onPress());
    expect(day.props.accessibilityState.selected).toBe(false);
    expect(text(tree)).toContain('Highest day');
  });
  it('keeps broad date evidence separate from the authoritative converted total and restores a cached day',async()=>{
    const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
    const open=vi.fn();
    const mixed={...report,reportingCurrency:'CAD',convertedTotals:{confirmedMinorUnits:'1000',provisionalMinorUnits:'0',confirmedCount:2,provisionalCount:0},convertedDailyTotals:report.dailyTotals.map(({date,confirmedMinorUnits,provisionalMinorUnits})=>({date,confirmedMinorUnits,provisionalMinorUnits})),fx:{...report.fx,complete:true}};
    const service={readCategories:async()=>'{"categories":[]}',readTransactions:vi.fn(async({from}:any)=>({items:[{...transaction,id:from,merchant:'Transfer '+from,kind:'transfer',currency:'CNY',signedMinorUnits:'-1100'}],nextCursor:null,limit:50}))};
    const props={...actions,onOpenCategoryActivity:open,dark:false,state:ready(mixed),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']};
    vi.useFakeTimers();let tree:any;
    try{
      await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(OverviewView,props)));});
      await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
      expect(service.readTransactions).toHaveBeenCalledWith(expect.objectContaining({from:'2026-10-17',to:'2026-10-17',currency:null}));
      expect(tree.root.findByProps({accessibilityLabel:'CAD 10.00'})).toBeTruthy();
      const transfer=tree.root.find((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open activity: Transfer 2026-10-17'));
      const screen=text(tree);
      expect(screen.indexOf('1 transaction needs review')).toBeGreaterThan(-1);
      expect(screen.indexOf('1 transaction needs review')).toBeLessThan(screen.indexOf('Open activity: Transfer'));
      expect(transfer.props.accessibilityLabel).toContain('Transfers are excluded from spending.');
      expect(transfer.props.accessibilityLabel).not.toMatch(/confirmed/i);
      act(()=>transfer.props.onPress());
      expect(open).toHaveBeenCalledWith(expect.objectContaining({currency:'CNY',accountLabel:'RBC',kind:'transfer'}));
      const mark=(day:string)=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith(day+', CAD,'))[0];
      act(()=>mark('Oct 16, 2026').props.onPress());
      expect(text(tree)).not.toContain('Transfer 2026-10-17');
      await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
      expect(text(tree)).toContain('Transfer 2026-10-16');
      act(()=>mark('Oct 17, 2026').props.onPress());
      expect(text(tree)).toContain('Transfer 2026-10-17');expect(service.readTransactions).toHaveBeenCalledTimes(2);
      press(tree,'CAD 10.00');expect(tree.root.findByType('Modal')).toBeTruthy();
    }finally{act(()=>tree?.unmount());vi.useRealTimers();}
  });
  it('claims horizontal scrub only after directional intent and reads the mark at the touched position',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    const chart=tree.root.find((n:any)=>n.type==='View'&&n.props.onMoveShouldSetResponderCapture);
    const point=(pageX:number,pageY:number)=>({nativeEvent:{pageX,pageY}});
    act(()=>chart.props.onLayout({nativeEvent:{layout:{width:280}}}));
    chart.props.onStartShouldSetResponderCapture(point(10,10));
    expect(chart.props.onMoveShouldSetResponderCapture(point(12,55))).toBe(false);
    expect(chart.props.onMoveShouldSetResponderCapture(point(66,13))).toBe(true);
    act(()=>chart.props.onResponderMove(point(90,13)));
    const selected=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Oct 13, 2026, CAD'))[0];
    expect(selected.props.accessibilityState.selected).toBe(true);act(()=>tree.unmount());
  });
  it('gives both chart arrows 48dp targets and lets the compact range open dated values',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    for(const label of ['Previous days','Next days']){
      const arrow=tree.root.findByProps({accessibilityLabel:label});
      expect(arrow.props.style).toMatchObject({width:48,minHeight:48});
    }
    const range=tree.root.findByProps({accessibilityLabel:'Daily breakdown'});
    expect(range.findAllByType('Text').some((node:any)=>node.children.includes('Daily breakdown'))).toBe(true);
    expect(range.props.accessibilityValue.text).toContain('Oct 17, 2026');
    act(()=>range.props.onPress());expect(range.props.accessibilityState.expanded).toBe(true);
    expect(tree.root.findAll((node:any)=>node.type==='Pressable'&&/^2026-10-\d{2}, CAD,/.test(node.props.accessibilityLabel))).toHaveLength(7);
    const day=tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('2026-10-16, CAD,'))[0];
    act(()=>day.props.onPress());expect(range.props.accessibilityState.expanded).toBe(false);
    expect(text(tree)).toContain('Selected day');act(()=>tree.unmount());
  });
  it('changes the seven-day mark window and returns to later days',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    press(tree,'Previous days');
    expect(text(tree)).toContain('Oct 8, 2026');
    press(tree,'Next days');
    expect(text(tree)).toContain('Oct 17, 2026');
  });
  it('keeps an unavailable comparison in details and displays a signed refund only on selection',()=>{
    const negative={...report,from:'2026-10-16',to:'2026-10-16',dailyTotals:[report.dailyTotals[1]]};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(negative),previous:{phase:'offline',data:null,message:'Offline'},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).not.toContain('First day');expect(text(tree)).not.toContain('Previous period unavailable');
    const bar=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 16, 2026, CAD'))[0];
    expect(bar.props.accessibilityState.selected).toBe(true);
    act(()=>bar.props.onPress());
    expect(text(tree)).toContain('Selected day');
    expect(text(tree)).toContain('-2.00');
    press(tree,'Report details');
    expect(text(tree)).toContain('Previous period unavailable');
  });
  it('scrubs from the original amount to an FX gap and a known zero in their actual calendar slots',()=>{
    const partial={
      ...report,reportingCurrency:'CAD',
      dailyTotals:[report.dailyTotals[0],{...report.dailyTotals[1],currency:'CNY'}],
      convertedTotals:{confirmedMinorUnits:'100',provisionalMinorUnits:'0',confirmedCount:1,provisionalCount:0},
      convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'100',provisionalMinorUnits:'0'}],
    };
    const tree=render(OverviewView,{...actions,dark:false,state:ready(partial),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-17, CAD 1.00'})).toBeTruthy();
    expect(text(tree)).toContain('Excludes CNY entries without rates.');
    expect(text(tree)).not.toContain('Highest day');
    const chart=tree.root.find((node:any)=>node.type==='View'&&node.props.onResponderMove);
    act(()=>chart.props.onLayout({nativeEvent:{layout:{width:280}}}));
    act(()=>chart.props.onResponderMove({nativeEvent:{pageX:220}}));
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-16, No converted amount'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Oct 16, 2026, CAD, No converted amount'}).props.accessibilityState.selected).toBe(true);
    act(()=>chart.props.onResponderMove({nativeEvent:{pageX:180}}));
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-15, CAD 0.00'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Oct 15, 2026, CAD, 0.00'}).props.accessibilityState.selected).toBe(true);
    press(tree,'Daily breakdown');
    press(tree,'2026-10-16, CAD, No converted amount');
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-16, No converted amount'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('labels the recorded-day timeline when the report is open-ended',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready({...report,from:null}),snapshot:null,lens:{window:'Custom',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).toContain('Only days with recorded amounts are shown.');
    expect(tree.root.findAllByProps({accessibilityLabel:'Oct 15, 2026, CAD, 0.00'})).toHaveLength(0);
    press(tree,'Oct 16, 2026, CAD, -2.00');
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-16, CAD -2.00'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('opens a 7-day group with partial FX and selects a different day from the accessible list',()=>{
    const missingDate={date:'2026-10-10',currency:'CNY',confirmedMinorUnits:'750',provisionalMinorUnits:'0'};
    const earlyDate={date:'2026-10-03',currency:'CAD',confirmedMinorUnits:'300',provisionalMinorUnits:'0'};
    const converted={...report,from:'2026-09-11',to:'2026-10-31',reportingCurrency:'CAD',
      dailyTotals:[report.dailyTotals[0],earlyDate,missingDate,{...missingDate,date:'2026-10-18'}],
      convertedTotals:{confirmedMinorUnits:'1500',provisionalMinorUnits:'0',confirmedCount:2,provisionalCount:0},
      convertedDailyTotals:[report.dailyTotals[0],earlyDate],
    };
    const tree=render(OverviewView,{...actions,dark:false,state:ready(converted),snapshot:null,lens:{window:'Custom',include:false,source:null},currencies:['CAD','CNY']});
    expect(text(tree)).toContain('7-day totals');
    expect(text(tree)).toContain('Excludes CNY entries without rates.');
    expect(tree.root.findByProps({accessibilityLabel:'Oct 9, 2026 – Oct 15, 2026, CAD, No converted amount'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-17, CAD 12.00'})).toBeTruthy();
    press(tree,'Choose chart range');
    press(tree,'Next ranges');
    expect(tree.root.findByProps({accessibilityLabel:'Oct 30, 2026 – Oct 31, 2026'}).props.accessibilityValue.text).toBe('CAD 0.00');
    press(tree,'Previous ranges');
    const group=tree.root.findByProps({accessibilityLabel:'Oct 2, 2026 – Oct 8, 2026'});
    expect(group.props.accessibilityValue.text).toBe('CAD 3.00');
    expect(group.props.style.minHeight).toBeGreaterThanOrEqual(48);
    act(()=>group.props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-03, CAD 3.00'})).toBeTruthy();
    press(tree,'Daily breakdown');
    const day=tree.root.findByProps({accessibilityLabel:'2026-10-02, CAD, 0.00'});
    expect(day.props.style[0].minHeight).toBeGreaterThanOrEqual(48);
    act(()=>day.props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-02, CAD 0.00'})).toBeTruthy();
    press(tree,'Oct 9, 2026 – Oct 15, 2026, CAD, No converted amount');
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-10, No converted amount'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('groups longer reports into clipped months and keeps currency totals separate',()=>{
    const source={...report,from:'2026-07-15',
      dailyTotals:[...report.dailyTotals,
        {date:'2026-08-13',currency:'CAD',confirmedMinorUnits:'250',provisionalMinorUnits:'0'},
        {date:'2026-08-12',currency:'CNY',confirmedMinorUnits:'2000',provisionalMinorUnits:'0'}],
    };
    const tree=render(OverviewView,{...actions,dark:false,state:ready(source),snapshot:null,lens:{window:'Custom',include:false,source:null},currencies:['CAD','CNY']});
    expect(text(tree)).toContain('Monthly totals');
    expect(tree.root.findByProps({accessibilityLabel:'Highest day · 2026-10-17, CAD 12.00'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Jul 15, 2026 – Jul 31, 2026, CAD, 0.00'})).toBeTruthy();
    const august='Aug 1, 2026 – Aug 31, 2026';
    expect(tree.root.findByProps({accessibilityLabel:`${august}, CAD, 2.50`})).toBeTruthy();
    press(tree,'CNY');
    expect(tree.root.findAllByProps({accessibilityLabel:`${august}, CAD, 2.50`})).toHaveLength(0);
    press(tree,`${august}, CNY, 20.00`);
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-08-12, CNY 20.00'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('marks partial spending beside the total and explains missing rates in details',()=>{
    const partial={...report,reportingCurrency:'CAD',currencyTotals:[...report.currencyTotals,{...report.currencyTotals[0],currency:'USD'}],convertedTotals:{confirmedMinorUnits:'1500',provisionalMinorUnits:'0',confirmedCount:3,provisionalCount:0},convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'1500',provisionalMinorUnits:'0'}],fx:{...report.fx,unavailableSourceCurrencies:['USD']}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(partial),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    expect(text(tree)).toContain('Excludes USD entries without rates.');
    expect(text(tree)).not.toContain('Foreign spending included:');
    expect(text(tree)).not.toContain('Entries without rates were excluded in USD.');
    press(tree,'Report details');
    expect(text(tree)).toContain('Foreign spending included:');
    expect(text(tree)).toContain('Entries without rates were excluded in USD.');
    expect(text(tree)).toContain('Oct 16, 2026 – Oct 17, 2026');
    expect(text(tree)).not.toContain('Source currency audit');
  });
  it.each([false,true])('distinguishes unavailable conversion from covered zero (covered: %s)', (covered)=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(conversionOf(covered)),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    if(covered){
      expect(tree.root.findAllByProps({accessibilityLabel:'CAD 0.00'}).length).toBeGreaterThan(0);
    }else{
      expect(text(tree)).toContain('Converted total unavailable');
      expect(text(tree)).not.toContain('$0.00');
      expect(text(tree)).not.toContain('Foreign spending included');
      expect(text(tree)).not.toContain('Entries without rates were excluded in CNY.');
      expect(tree.root.findAllByProps({accessibilityLabel:'Daily breakdown'})).toHaveLength(0);
      press(tree,'Report details');
      expect(text(tree)).toContain('Reporting currency');
      expect(text(tree)).toContain('Entries without rates were excluded in CNY.');
      expect(text(tree)).toContain('No effective rate date was recorded.');
      expect(text(tree)).not.toContain('Frankfurter');
    }
  });
  it.each([null,'CAD'])('shows empty spending for excluded activity rows (reporting currency: %s)',reportingCurrency=>{
    const empty={...report,currencyTotals:[{currency:'CAD',confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:0,provisionalCount:0}],dailyTotals:[{date:'2026-10-17',currency:'CAD',confirmedMinorUnits:'0',provisionalMinorUnits:'0'}],reportingCurrency,convertedTotals:reportingCurrency?{confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:0,provisionalCount:0}:null,fx:{...report.fx,complete:true,unavailableSourceCurrencies:[]}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(empty),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).toContain('No spending in this period');
    expect(tree.root.findAllByProps({accessibilityLabel:'CAD 0.00'})).toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Daily breakdown'})).toHaveLength(0);
    expect(tree.root.findByProps({accessibilityLabel:'Choose spending period'})).toBeTruthy();
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('No spending in this period');
    expect(details).not.toContain('All spending was already in CAD.');
    expect(details).not.toContain('No effective rate date was recorded.');
  });
  it('uses transaction counts for zero-net CAD spending and skips provider evidence for identity conversion',()=>{
    const cad={...report.currencyTotals[1],confirmedMinorUnits:'0'};
    const identity={...report,reportingCurrency:'CAD',currencyTotals:[{...report.currencyTotals[0],confirmedCount:0,confirmedMinorUnits:'0',provisionalCount:1,provisionalMinorUnits:'25'},cad],dailyTotals:[],convertedTotals:cad,fx:{...report.fx,complete:true,unavailableSourceCurrencies:[],earliest:null,latest:null}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(identity),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('All spending was already in CAD.');
    expect(details).toContain('CAD 0.00');
    expect(details).not.toContain('Frankfurter');
    expect(details).not.toContain('Effective rate date');
  });
  it.each([
    ['2026-10-16','2026-10-16','Effective rate date','Oct 16, 2026'],
    ['2026-10-16',null,'Earliest known rate date','Oct 16, 2026'],
    [null,'2026-10-17','Latest known rate date','Oct 17, 2026'],
    ['2026-02-30','2026-10-17','Latest known rate date','Oct 17, 2026'],
  ])('renders the known effective date evidence for %s and %s with a CAD source filter', (earliest,latest,label,date)=>{
    const converted={...report,reportingCurrency:'CAD',convertedTotals:{...report.currencyTotals[1],confirmedCount:3},fx:{...report.fx,complete:true,unavailableSourceCurrencies:[],earliest,latest}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(converted),snapshot:null,lens:{window:'Month',include:false,source:'CAD'},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('Frankfurter daily rates');
    expect(details).toContain('Transaction lock dates');
    expect(details).toContain(label);
    expect(details.filter((line:string)=>line===date)).toHaveLength(1);
    expect(details).not.toContain('All spending was already in CAD.');
  });
  it('uses the report scope for foreign conversion evidence when the displayed source amounts are filtered',()=>{
    const converted={...report,reportingCurrency:'CAD',convertedTotals:{...report.currencyTotals[1],confirmedMinorUnits:'1400',confirmedCount:3},fx:{...report.fx,complete:true,unavailableSourceCurrencies:[]}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(converted),snapshot:null,lens:{window:'Month',include:false,source:'CNY'},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('CNY 20.00');
    expect(details).not.toContain('CAD 10.00');
    expect(details).toContain('Foreign spending included: 4.00 CAD. Covered sources: 20.00 CNY.');
  });
  it('renders report instants in the reporting zone and makes source coverage and counts readable',()=>{
    const dated={...report,from:'2026-10-17',asOf:'2026-10-17T00:30:00Z',timeBasis:'accounting_date',excludedCount:1,sourceCoverage:[{source:'lunchflow',count:1},{source:'custom-feed',count:2},{source:'__proto__',count:0},{source:'plaid',count:3}]};
    const snapshot={snapshotAt:'2026-10-17T01:30:00Z',timeZone:'Asia/Shanghai',accounts:[{}]};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(dated),snapshot,previous:{phase:'error',message:'Fixture',data:null},lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const modal=tree.root.findByType('Modal');
    const details=modalText(tree);
    expect(details).toContain('Oct 17, 2026');
    expect(details).toEqual(expect.arrayContaining([expect.stringMatching(/Oct 16, 2026.*8:30\s*PM EDT/),expect.stringMatching(/Oct 16, 2026.*9:30\s*PM EDT/)]));
    for(const value of ['Accounting date','1 account','Excluded from spending','1 entry','2 entries','Lunch Flow','Plaid','Custom feed','Proto','Previous period unavailable. Refresh the report to try again.']) expect(details).toContain(value);
    expect(modal.findAllByType('Text').filter((node:any)=>node.props.accessibilityRole==='header').map((node:any)=>node.children.join(''))).toEqual(['Report details','Report scope','Original currencies','Dates and coverage','Source coverage']);
    expect(details.join(' ')).not.toContain('accounting_date');
  });
  it('keeps source amounts visible when date and zone metadata are invalid',()=>{
    const invalid={...report,asOf:'2026-03-00T00:01:00Z',timeZone:'invalid_zone',timeBasis:'bank_posted_date'};
    const snapshot={snapshotAt:'2026-10-17T01:30:00Z',accounts:[{},{}]};
    const tree=render(OverviewView,{...actions,dark:true,state:ready(invalid),snapshot,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    for(const value of ['Bank posted date','Unavailable','2 accounts','CAD 10.00','CNY 20.00']) expect(details).toContain(value);
    expect(details).toContainEqual(expect.stringMatching(/Oct 17, 2026.*1:30\s*AM UTC/));
    expect(details).not.toContain('invalid_zone');
    expect(details).not.toContain('Currency conversion');
  });
  it.each([
    ['CAD','仅限 CAD 交易'],
    ['EUR','此期间无 EUR 支出'],
  ])('localizes the %s source and shows the provisional basis once',(source,expected)=>{
    const language=vi.spyOn(mobileLanguage,'useMobileLanguage').mockReturnValue({language:'zh-Hans',status:'idle',t:translatorFor('mobile','zh-Hans')});
    try{
      const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:true,source},currencies:['CAD','EUR']});
      const visible=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
      expect(visible).toContain(expected);
      expect(visible.filter((value:string)=>value.includes('包含暂定交易'))).toHaveLength(1);
      expect(visible.join(' ')).not.toMatch(/transactions only|Includes provisional activity|spending in this period/);
      act(()=>tree.unmount());
    }finally{language.mockRestore();}
  });
  it('keeps currencies separate and exposes the selected provisional spending lens',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready({...report,includeProvisional:true}),snapshot:null,lens:{window:'Month',include:true,source:null},currencies:['CAD','CNY']});
    expect(tree.root.findByProps({accessibilityLabel:'CAD 12.50'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'CNY 20.00'})).toBeTruthy();
    expect(text(tree)).toContain('Includes provisional activity');
    press(tree,'Report details');
    expect(text(tree)).toContain('All source currencies');
    expect(text(tree)).toContain('Confirmed CAD 10.00');
    expect(text(tree)).toContain('Provisional CAD 2.50');
  });
  it('keeps report filters available when a report cannot load',()=>{
    const onRetry=vi.fn();
    const tree=render(OverviewView,{...actions,onRetry,dark:false,state:{phase:'error',data:null,message:'Unavailable'},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report filters')).toHaveLength(1);
    expect(text(tree)).toContain('Unavailable');
    press(tree,'Refresh report');
    expect(onRetry).toHaveBeenCalledOnce();
  });
  it.each([
    ['zh-Hans','已启用 0 个筛选条件','已启用 1 个筛选条件','账户：Everyday','来源：手动录入','商户名称未知','未分类','不可用'],
    ['zh-Hant','已啟用 0 個篩選條件','已啟用 1 個篩選條件','帳戶：Everyday','來源：手動錄入','商家名稱不明','未分類','無法使用'],
  ] as const)('counts filters and localizes spoken Activity metadata in %s',(locale,zero,one,...rest)=>{
    const [account,source,missingMerchant,missingCategory,unavailable]=rest;
    const language=vi.spyOn(mobileLanguage,'useMobileLanguage').mockReturnValue({language:locale,status:'idle',t:translatorFor('mobile',locale)});
    try{
      const items=[{...transaction,accountLabel:'Everyday',sourceLabel:'manual'},{...transaction,id:'missing',merchant:null,category:null,accountLabel:null,sourceLabel:null}];
      const props={...actions,dark:false,state:ready({items,nextCursor:null,limit:50}),filters:{},selected:null};
      const tree=render(ActivityView,props);
      expect(text(tree)).toContain(zero);
      const labels=tree.root.findAllByType('Pressable').map((node:any)=>node.props.accessibilityLabel).filter(Boolean);
      const actual=labels.find((label:string)=>label.includes('Cafe'));
      for(const fragment of ['Food','支出',account,source])expect(actual).toContain(fragment);
      const missing=labels.find((label:string)=>label.includes(missingMerchant));
      expect(missing).toContain(missingCategory);
      expect(missing.split(unavailable)).toHaveLength(3);
      act(()=>tree.update(React.createElement(ActivityView,{...props,filters:{currency:'CAD'}})));
      expect(text(tree)).toContain(one);
      act(()=>tree.unmount());
    }finally{language.mockRestore();}
  });
});
