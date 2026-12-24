import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
import {ReducedMotionContext} from '../mobile/src/features/auth/presentationPolicy';
import {march,february,today,prior,report,mixed,unconverted} from './fixtures/pulse-chart';
import {freshHome} from '../shared/pulse-navigation';
import {report as nativeReport} from './fixtures/mobile-finance';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {act,create}=require('react-test-renderer');
const dimensions=vi.hoisted(()=>({width:390,height:844,fontScale:1}));
const services=vi.hoisted(()=>({readReportEvidence:vi.fn(),executePulse:vi.fn()}));
const backs=vi.hoisted(()=>[] as (()=>boolean)[]);
const timing=vi.hoisted(()=>vi.fn((_opacity:unknown,_options:unknown)=>({start:vi.fn(),stop:vi.fn()})));
vi.mock('../shared/pulse-home',async original=>{
  const home=await original<typeof import('../shared/pulse-home')>();
  return {...home,chartPresentation:vi.fn(home.chartPresentation)};
});
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:services}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:services}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js',()=>({
  Canvas:'Canvas',Group:'Group',Path:'Path',Circle:'Circle',Line:'Line',LinearGradient:'LinearGradient',DashPathEffect:'DashPathEffect',
  vec:(x:number,y:number)=>({x,y}),
}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  TurboModuleRegistry:{getEnforcing:()=>services},StyleSheet:{create:(v:unknown)=>v},RefreshControl:'RefreshControl',ScrollView:'ScrollView',View:'View',Text:'Text',TextInput:'TextInput',Image:'Image',
  Pressable:'Pressable',FlatList:'FlatList',Platform:{OS:'android'},ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,
  useWindowDimensions:()=>dimensions,BackHandler:{addEventListener:(_:string,handler:()=>boolean)=>{backs.push(handler);return {remove(){backs.splice(backs.indexOf(handler),1);}};}},
  Animated:{Value:class{constructor(public value:number){} setValue(value:number){this.value=value;}},View:'AnimatedView',timing},
}));
const path='../mobile/src/screens/HomeOutlet';
const {HomeOutlet}=await import(path);
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});

async function mountRefresh(options:{state?:object;executePulse?:()=>Promise<string>;applyUpdates?:boolean}={}){
  services.readReportEvidence.mockReset().mockImplementation(async query=>JSON.stringify({report:query.startDate===march.from?report(march,today):report(february,prior)}));
  services.executePulse.mockReset().mockImplementation(options.executePulse??(async()=>JSON.stringify({version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]}})));
  const home:any={identity:{userId:march.ownerId,ledgerId:march.ledgerId},visible:true,state:{...freshHome(),...options.state},update:vi.fn()};
  if(options.applyUpdates)home.update.mockImplementation((change:any)=>Object.assign(home.state,change));
  // The fake controller's reload/reloadNow are causal (#161 T8 caveat): each
  // bumps the report revision itself, as the real controller does on a fresh
  // flight, so a pull/retry press re-reads through its own dispatch alone.
  const scrollTo=vi.fn();
  const controller={snapshot:{current:()=>({data:{accounts:[{id:march.accountIds[0]}]}})},
    report:{current:()=>({phase:'ready',data:{...nativeReport,...march}}),revision:1},
    refreshing:false,reload:vi.fn(),reloadNow:vi.fn(),lock:vi.fn(),lens:{window:'Month',include:false,source:null}};
  controller.reload.mockImplementation(()=>{controller.report.revision++;return Promise.resolve();});
  controller.reloadNow.mockImplementation(()=>{controller.report.revision++;return Promise.resolve();});
  let tree:any;
  const render=(reduced=false)=>act(async()=>{
    const element=React.createElement(ReducedMotionContext.Provider,{value:reduced},
      React.createElement(HomeOutlet,{controller,home,dark:true,currencies:['CAD']}));
    if(tree)tree.update(element);else tree=create(element,{createNodeMock:(node:any)=>node.type==='ScrollView'?{scrollTo}:undefined});
  });
  await render();
  return {tree,controller,render,home,scrollTo};
}

// Overview hang: an optional refinement or the saved-default read that never
// settles must not strand the skeleton. Each test hangs one branch forever and
// expects the chart (or the loading Status) within the production deadline.
describe('Overview hang deadlines',()=>{
  const totalOf=(tree:any)=>tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'});
  const totalOf190=(tree:any)=>tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'});
  const skeletonOf=(tree:any)=>tree.root.findAllByProps({testID:'pulse-home-skeleton'});
  const advance=async(ms:number)=>{await act(async()=>{await vi.advanceTimersByTimeAsync(ms);});};
  const marchEvidence=async(query:any)=>JSON.stringify({report:query.startDate===march.from?report(march,today):report(february,prior)});

  it('T1 shows the chart when the currency:null totals read never settles',async()=>{
    const {tree,controller,home,render}=await mountRefresh({state:{defaultApplied:true}});
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    try{
      home.state.currency='CAD';
      const settled=controller.report.current();
      controller.report.current=()=>({...settled,data:{...settled.data,reportingCurrency:null}} as never);
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(async query=>{
        if(query.startDate===march.from&&!query.currency)return new Promise<string>(()=>{});
        const rows=query.startDate===march.from?mixed.filter(row=>!query.currency||row.currency===query.currency):[];
        return JSON.stringify({report:report({...unconverted,from:query.startDate,to:query.endDate,filters:{category:null,currency:query.currency}} as never,rows)});
      });
      controller.report.revision++;
      await render();
      await advance(3000);
      await render();
      expect(totalOf(tree)).toHaveLength(1);
    }finally{act(()=>tree.unmount());vi.useRealTimers();}
  });

  it('T2 shows the chart when the previous-period read never settles',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    const {tree,controller,render}=await mountRefresh();
    try{
      expect(totalOf(tree)).toHaveLength(1);
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(async query=>{
        if(query.startDate===february.from)return new Promise<string>(()=>{});
        return JSON.stringify({report:report(march,today.filter(row=>row.id!=='bar'))});
      });
      controller.report.revision++;
      await render();
      expect(totalOf190(tree)).toHaveLength(0);
      await advance(3000);
      await render();
      expect(totalOf190(tree)).toHaveLength(1);
      expect(totalOf(tree)).toHaveLength(0);
    }finally{act(()=>tree.unmount());vi.useRealTimers();}
  });

  it('T3 shows the first chart when the original-lane re-read never settles',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    const {tree,controller,render}=await mountRefresh();
    try{
      const settled=controller.report.current();
      controller.report.current=()=>({...settled,data:{...settled.data,reportingCurrency:null} as never});
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(async query=>{
        if(query.startDate===march.from&&query.currency==='CAD')return new Promise<string>(()=>{});
        const period={...unconverted,from:query.startDate,to:query.endDate,filters:{category:null,currency:query.currency}};
        return JSON.stringify({report:report(period as never,query.startDate===march.from?mixed:[])});
      });
      controller.report.revision++;
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      await advance(3000);
      await render();
      expect(totalOf(tree).length).toBeGreaterThan(0);
    }finally{act(()=>tree.unmount());vi.useRealTimers();}
  });

  it('T4 lets pull-to-refresh escape a hung first read when no chart is shown',async()=>{
    const {tree,controller,render}=await mountRefresh();
    try{
      expect(totalOf(tree)).toHaveLength(1);
      expect(controller.reload).not.toHaveBeenCalled();
      expect(controller.reloadNow).not.toHaveBeenCalled();
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(()=>new Promise<string>(()=>{}));
      controller.lens={...controller.lens,window:'Week'};
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      const pull=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
      act(()=>pull().onRefresh());
      expect(controller.reloadNow).toHaveBeenCalledTimes(1);
      expect(controller.reload).not.toHaveBeenCalled();
      services.readReportEvidence.mockImplementation(marchEvidence);
      await render();
      expect(totalOf(tree)).toHaveLength(1);
    }finally{act(()=>tree.unmount());}
  });

  it('T5 settles the default gate when the preference read never settles',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    const {tree,home,render}=await mountRefresh({executePulse:()=>new Promise<string>(()=>{})});
    try{
      expect(totalOf(tree)).toHaveLength(0);
      expect(skeletonOf(tree)).toHaveLength(1);
      await advance(5000);
      await render();
      expect(home.state.defaultApplied).toBeFalsy();
      expect(totalOf(tree)).toHaveLength(1);
      expect(skeletonOf(tree)).toHaveLength(0);
    }finally{act(()=>tree.unmount());vi.useRealTimers();}
  });

  it('T6 shows the loading Status instead of the skeleton when the snapshot is missing',async()=>{
    const {tree,controller,render}=await mountRefresh();
    try{
      expect(controller.reload).not.toHaveBeenCalled();
      expect(controller.reloadNow).not.toHaveBeenCalled();
      const settled=controller.report.current();
      controller.report.current=()=>({...settled,data:null} as never);
      await render();
      expect(skeletonOf(tree)).toHaveLength(0);
      const spinner=tree.root.findAllByType('ActivityIndicator');
      expect(spinner).toHaveLength(1);
      expect(spinner[0].props.accessibilityLabel).toBe('Loading report');
      const pull=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
      // No chart shown (selectionless ready): the pull must go to reloadNow,
      // the only call that can escape a hung snapshot flight. Plain
      // reload() would dedupe into it forever.
      act(()=>pull().onRefresh());
      expect(controller.reloadNow).toHaveBeenCalledTimes(1);
      expect(controller.reload).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });

  it('T7 retries the first chart read after a hide while it hung',async()=>{
    const {tree,controller,home,render}=await mountRefresh({state:{defaultApplied:true}});
    try{
      expect(totalOf(tree)).toHaveLength(1);
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(()=>new Promise<string>(()=>{}));
      controller.lens={...controller.lens,window:'Week'};
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      expect(skeletonOf(tree)).toHaveLength(1);
      services.readReportEvidence.mockImplementation(marchEvidence);
      home.visible=false;
      await render();
      home.visible=true;
      await render();
      await act(async()=>{await new Promise(r=>setImmediate(r));});
      expect(totalOf(tree)).toHaveLength(1);
    }finally{act(()=>tree.unmount());}
  });

  // The error/retry link rendered for a failed chart read (ReportContent).
  const retryLink=(tree:any)=>tree.root.findAll((node:any)=>
    node.type==='Pressable'&&typeof node.props.accessibilityLabel==='string'&&/Could not load spending/.test(node.props.accessibilityLabel));

  it('T8 settles a never-settling first read at the required deadline and shows the error/retry link',async()=>{
    // Mount first so the chart is shown, then change the period so the new
    // selection has no cached chart and its required first read is stuck:
    // the skeleton shows (nothing kept) until the deadline fires.
    const {tree,controller,render}=await mountRefresh({state:{defaultApplied:true}});
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    try{
      expect(totalOf(tree)).toHaveLength(1);
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(async query=>{
        if(query.startDate===march.from)return new Promise<string>(()=>{});
        return marchEvidence(query);
      });
      controller.lens={...controller.lens,window:'Week'};
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      expect(retryLink(tree)).toHaveLength(0);
      expect(skeletonOf(tree)).toHaveLength(1);
      await advance(45000);
      await render();
      // Deadline fires: skeleton leaves and the error/retry link
      // ("Could not load spending · Retry") is offered instead.
      expect(skeletonOf(tree)).toHaveLength(0);
      expect(totalOf(tree)).toHaveLength(0);
      const link=retryLink(tree)[0];
      expect(link).toBeDefined();
      expect(link.props.accessibilityLabel).toBe('Could not load spending · Retry');
      // The retry press itself re-reads: the fake controller's reloadNow
      // bumps the revision (as the real controller does), so no manual
      // revision++ is needed — the chart appears from the press alone.
      services.readReportEvidence.mockImplementation(marchEvidence);
      act(()=>link.props.onPress());
      await render();
      expect(totalOf(tree)).toHaveLength(1);
      expect(retryLink(tree)).toHaveLength(0);
    }finally{act(()=>tree.unmount());vi.useRealTimers();}
  });

  it('T9 keeps the shown chart and shows the error/retry link when a refresh read hangs past the deadline',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    const {tree,controller,render}=await mountRefresh({state:{defaultApplied:true}});
    try{
      // Shown chart on screen.
      expect(totalOf(tree)).toHaveLength(1);
      expect(retryLink(tree)).toHaveLength(0);
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(async query=>{
        if(query.startDate===march.from)return new Promise<string>(()=>{});
        return marchEvidence(query);
      });
      controller.report.revision++;
      await render();
      // While the refresh read is in flight the kept chart stays visible.
      expect(totalOf(tree)).toHaveLength(1);
      expect(retryLink(tree)).toHaveLength(0);
      await advance(45000);
      await render();
      // Deadline fires: the kept chart total stays and the error/retry
      // link appears next to it; no skeleton.
      expect(skeletonOf(tree)).toHaveLength(0);
      expect(totalOf(tree)).toHaveLength(1);
      const link=retryLink(tree)[0];
      expect(link).toBeDefined();
      expect(link.props.accessibilityLabel).toBe('Could not load spending · Retry');
    }finally{act(()=>tree.unmount());vi.useRealTimers();}
  });

  it('T10 routes a no-chart pull to reloadNow even when no chart read is pending (hung snapshot flight)',async()=>{
    // A hung snapshot flight shows no chart and no pending chart read:
    // report still loading (or ready but selectionless), so ready=false and
    // pending=false. The old routing called plain reload(), which dedupes
    // into that hung flight forever; the pull must reach reloadNow even
    // though reading.current is false (idle-looking).
    const {tree,controller,render}=await mountRefresh();
    try{
      expect(totalOf(tree)).toHaveLength(1);
      services.readReportEvidence.mockClear();
      expect(controller.reloadNow).not.toHaveBeenCalled();
      expect(controller.reload).not.toHaveBeenCalled();
      // Simulate the hung snapshot flight: report loading, no current chart.
      const settled=controller.report.current();
      controller.report.current=()=>({phase:'loading',data:null} as never);
      controller.lens={...controller.lens,window:'Week'};
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      const pull=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
      // The second flight's snapshot+report resolve: the fake reloadNow
      // bumps the revision and (with the report ready again) a fresh chart
      // read lands. Keep the evidence resolving from the press onward.
      services.readReportEvidence.mockImplementation(marchEvidence);
      controller.report.current=()=>{
        const revision=controller.report.revision;
        return revision>1?settled:{phase:'loading',data:null} as never;
      };
      act(()=>pull().onRefresh());
      expect(controller.reloadNow).toHaveBeenCalledTimes(1);
      expect(controller.reload).not.toHaveBeenCalled();
      await render();
      await act(async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));});
      await render();
      expect(totalOf(tree)).toHaveLength(1);
      expect(skeletonOf(tree)).toHaveLength(0);
    }finally{act(()=>tree.unmount());}
  });

  it('T11a shows the loading spinner (not the skeleton) for a selectionless ready report while the snapshot loads',async()=>{
    const {tree,controller,render}=await mountRefresh();
    try{
      expect(totalOf(tree)).toHaveLength(1);
      // Ready report with data, but the snapshot has not landed: no selection
      // can form, so ready=false. The synthesized loading state must lose
      // the data (else Status goes quiet and the empty screen has nothing).
      controller.snapshot.current=()=>({phase:'loading',data:null,message:null} as never);
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      expect(skeletonOf(tree)).toHaveLength(0);
      const spinner=tree.root.findAllByType('ActivityIndicator');
      expect(spinner).toHaveLength(1);
      expect(spinner[0].props.accessibilityLabel).toBe('Loading report');
      const pull=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
      act(()=>pull().onRefresh());
      expect(controller.reloadNow).toHaveBeenCalledTimes(1);
      expect(controller.reload).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });

  it('T11b shows the snapshot error message and a working Refresh report action for a selectionless ready report',async()=>{
    const {tree,controller,render}=await mountRefresh();
    try{
      expect(totalOf(tree)).toHaveLength(1);
      controller.snapshot.current=()=>({phase:'error',data:null,message:'The native service could not load this view. Try again.'} as never);
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      expect(skeletonOf(tree)).toHaveLength(0);
      const message=tree.root.findAll((node:any)=>node.type==='Text'&&typeof node.props.children==='string'&&node.props.children.includes('The native service could not load this view. Try again.'));
      expect(message).toHaveLength(1);
      const refresh=tree.root.findAllByProps({accessibilityLabel:'Refresh report'});
      expect(refresh).toHaveLength(1);
      expect(refresh[0].props.accessibilityRole).toBe('button');
      act(()=>refresh[0].props.onPress());
      expect(controller.reloadNow).toHaveBeenCalledTimes(1);
      expect(controller.reload).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
});
