import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
import {ReducedMotionContext} from '../mobile/src/features/auth/presentationPolicy';
import {march,february,today,prior,report} from './fixtures/pulse-chart';
import {freshHome} from '../shared/pulse-navigation';
import {report as nativeReport} from './fixtures/mobile-finance';
import {chartPresentation} from '../shared/pulse-home';
import {homeCopy} from '../shared/i18n/pulse-home';
import {chartSeries} from '../shared/spending-series';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {act,create}=require('react-test-renderer');
const dimensions=vi.hoisted(()=>({width:390,fontScale:1}));
const services=vi.hoisted(()=>({readReportEvidence:vi.fn(),executePulse:vi.fn()}));
const timing=vi.hoisted(()=>vi.fn((_opacity:unknown,_options:unknown)=>({start:vi.fn(),stop:vi.fn()})));
vi.mock('../shared/pulse-home',async original=>{
  const home=await original<typeof import('../shared/pulse-home')>();
  return {...home,chartPresentation:vi.fn(home.chartPresentation)};
});
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:services}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:services}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView'}));
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js',()=>({
  Canvas:'Canvas',Group:'Group',Path:'Path',Circle:'Circle',Line:'Line',LinearGradient:'LinearGradient',DashPathEffect:'DashPathEffect',
  vec:(x:number,y:number)=>({x,y}),
}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  TurboModuleRegistry:{getEnforcing:()=>services},StyleSheet:{create:(v:unknown)=>v},RefreshControl:'RefreshControl',ScrollView:'ScrollView',View:'View',Text:'Text',TextInput:'TextInput',Image:'Image',
  Pressable:'Pressable',FlatList:'FlatList',Platform:{OS:'android'},ActivityIndicator:'ActivityIndicator',
  useWindowDimensions:()=>dimensions,BackHandler:{addEventListener:()=>({remove(){}})},
  Animated:{Value:class{constructor(public value:number){} setValue(value:number){this.value=value;}},View:'AnimatedView',timing},
}));
const path='../mobile/src/screens/HomeOutlet';
const {HomeOutlet}=await import(path);
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});

async function mountRefresh(){
  services.readReportEvidence.mockReset().mockImplementation(async query=>JSON.stringify({report:query.startDate===march.from?report(march,today):report(february,prior)}));
  services.executePulse.mockResolvedValue('{}');
  const home={identity:{userId:march.ownerId,ledgerId:march.ledgerId},visible:true,state:freshHome(),update:vi.fn()};
  const controller={snapshot:{current:()=>({data:{accounts:[{id:march.accountIds[0]}]}})},
    report:{current:()=>({phase:'ready',data:{...nativeReport,...march}}),revision:1},
    refreshing:false,reload:vi.fn(),lock:vi.fn(),lens:{window:'Month',include:false,source:null}};
  let tree:any;
  const render=(reduced=false)=>act(async()=>{
    const element=React.createElement(ReducedMotionContext.Provider,{value:reduced},
      React.createElement(HomeOutlet,{controller,home,dark:true,currencies:['CAD']}));
    if(tree)tree.update(element);else tree=create(element);
  });
  await render();
  return {tree,controller,render,home};
}

async function mountExchange(){
  timing.mockClear();
  const {tree,home,render}=await mountRefresh();
  home.update.mockImplementation(change=>Object.assign(home.state,change));
  const button=()=>tree.root.findByProps({accessibilityLabel:home.state.mode==='chart'?'Quick look':'Chart'});
  let timestamp=1000;
  const swap=async(reduced=false,elapsed=500)=>{
    timestamp+=elapsed;
    act(()=>button().props.onPress({nativeEvent:{timestamp}}));
    await render(reduced);
  };
  return {tree,home,render,swap,button};
}

describe('Chart exchange happy',()=>{
  it('animates only the plot and keeps the total toggle and unfinished date',async()=>{
    const {tree,home,render,swap,button}=await mountExchange();
    try{
      Object.assign(home.state,{grouping:'weekly',day:'2026-03-08'});
      await render();
      const total=tree.root.findByProps({accessibilityLabel:'195.00 CAD'});
      const toggle=button(),field=tree.root.findByType('TextInput');
      act(()=>field.props.onChangeText('2026-0'));
      expect(timing).not.toHaveBeenCalled();
      await swap();
      expect(home.state.mode).toBe('quick_look');
      expect(timing).toHaveBeenCalledOnce();
      const plot=tree.root.findByType('AnimatedView');
      expect(plot.findAllByType('Canvas')).toHaveLength(1);
      expect(plot.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      expect(timing).toHaveBeenCalledWith(plot.props.style.opacity,{duration:200,toValue:1,useNativeDriver:true});
      expect(plot.props.style.opacity.value).toBeLessThan(1);
      expect(timing.mock.results[0].value.start).toHaveBeenCalledOnce();
      expect(button()).toBe(toggle);
      expect(tree.root.findByProps({accessibilityLabel:'195.00 CAD'})).toBe(total);
      expect(tree.root.findByType('TextInput')).toBe(field);
      expect(field.props.value).toBe('2026-0');
      await swap();
      expect(home.state.mode).toBe('chart');
      expect(home.state.day).toBe('2026-03-08');
      expect(tree.root.findByProps({accessibilityRole:'adjustable'}).props.accessibilityValue.now).toBe(1);
      expect(timing).toHaveBeenCalledTimes(2);
    }finally{act(()=>tree.unmount());}
  });

  it('restores a saved mode without an entrance or refresh replay',async()=>{
    const {tree,home,render}=await mountExchange();
    try{
      Object.assign(home.state,{mode:'quick_look',defaultApplied:true});
      await render();
      await render();
      expect(tree.root.findByProps({accessibilityLabel:'Chart'})).toBeTruthy();
      expect(timing).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
});

describe('Chart exchange failure',()=>{
  it('keeps the measured trace painted through a rapid pair of swaps',async()=>{
    const {tree,swap,home}=await mountExchange();
    try{
      const plot=tree.root.findByType('AnimatedView');
      const canvas=plot.findByType('Canvas');
      const slider=()=>plot.findByProps({accessibilityRole:'adjustable'}).props;
      const layout={nativeEvent:{layout:{width:320}}};
      act(()=>{canvas.parent.props.onLayout(layout);slider().onLayout(layout);});
      const surfaceHeight=canvas.props.style.height;
      // Yoga rounds each edge separately. A layout offset can resize a 360 dpi texture.
      const pixelHeight=()=>{
        const {height,top=0}=canvas.props.style;
        const scale=360/160;
        return Math.round((top+height)*scale)-Math.round(top*scale);
      };
      const fullPixels=pixelHeight();
      const curves=()=>canvas.findAllByType('Path').map((path:any)=>path.props.path);
      const painted=curves();
      const width=()=>plot.findByType('Canvas').findAllByType('Line')[0].props.p2.x;
      expect(width()).toBe(320);
      await swap();
      expect(width()).toBe(320);
      expect(plot.findByType('Canvas')).toBe(canvas);
      expect(canvas.props.style.height).toBe(surfaceHeight);
      expect(pixelHeight()).toBe(fullPixels);
      expect(curves()).toEqual(painted);
      expect(canvas.parent.props.style.height).toBeLessThan(surfaceHeight);
      expect(canvas.parent.props.style.overflow).toBe('hidden');
      expect(-canvas.props.style.transform[0].translateY+canvas.parent.props.style.height).toBe(surfaceHeight);
      expect(plot.findAllByType('View').some((view:any)=>view.props.onTouchEnd||view.props.onResponderMove)).toBe(false);
      await swap(false,40);
      expect(plot.findByType('Canvas')).toBe(canvas);
      expect(width()).toBe(320);
      expect(pixelHeight()).toBe(fullPixels);
      expect(canvas.props.style.transform[0].translateY).toBe(0);
      for(const [x,day] of [[16,march.from],[304,march.to]]){
        const event={nativeEvent:{pageX:x,pageY:42,locationX:x}};
        act(()=>{slider().onTouchStart(event);slider().onTouchEnd(event);});
        expect(home.update).toHaveBeenLastCalledWith({day,dayOnly:false});
      }
    }finally{act(()=>tree.unmount());}
  });

  it('settles rapid reversals without restarting motion or losing taps',async()=>{
    const {tree,swap,home}=await mountExchange();
    try{
      await swap();
      await swap(false,40);
      expect(home.state.mode).toBe('chart');
      expect(timing).toHaveBeenCalledOnce();
      expect(timing.mock.results[0].value.stop).toHaveBeenCalledOnce();
      expect(tree.root.findByType('AnimatedView').props.style.opacity.value).toBe(1);
      await swap(false,190);
      expect(home.state.mode).toBe('quick_look');
      expect(timing).toHaveBeenCalledOnce();
      expect(tree.root.findAllByProps({accessibilityRole:'adjustable'})).toHaveLength(0);
      await swap(false,200);
      expect(home.state.mode).toBe('chart');
      expect(timing).toHaveBeenCalledTimes(2);
    }finally{act(()=>tree.unmount());}
    expect(timing.mock.results[1].value.stop).toHaveBeenCalledOnce();
  });

  it('settles immediately when reduced motion changes during a swap',async()=>{
    const {tree,home,render,swap}=await mountExchange();
    try{
      await swap();
      expect(timing).toHaveBeenCalledOnce();
      await render(true);
      expect(timing.mock.results[0].value.stop).toHaveBeenCalledOnce();
      expect(tree.root.findByType('AnimatedView').props.style.opacity.value).toBe(1);
      await swap(true);
      expect(home.state.mode).toBe('chart');
      expect(tree.root.findByProps({accessibilityRole:'adjustable'})).toBeTruthy();
      await render(false);
      expect(timing).toHaveBeenCalledOnce();
    }finally{act(()=>tree.unmount());}
  });
});

it('does not rebuild an unchanged chart on snapshot-only refresh renders',async()=>{
  const {tree,render}=await mountRefresh();
  try{
    vi.mocked(chartPresentation).mockClear();
    await render();
    expect(vi.mocked(chartPresentation).mock.calls.length).toBe(0);
  }finally{act(()=>tree.unmount());}
});

it('keeps the selected chart on swaps and unchanged Activity returns, then reads a new revision',async()=>{
  const {tree,controller,home,render}=await mountRefresh();
  try{
    home.state.day='2026-03-08';
    await render();
    services.readReportEvidence.mockClear();
    vi.mocked(chartPresentation).mockClear();
    home.state.mode='quick_look';
    await render();
    expect(services.readReportEvidence).not.toHaveBeenCalled();
    home.visible=false;
    await render();
    home.visible=true;
    await render();
    expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
    services.readReportEvidence.mockClear();
    expect(chartPresentation).not.toHaveBeenCalled();
    expect(tree.root.findByProps({accessibilityLabel:'View payments'})).toBeTruthy();
    home.visible=false;
    controller.report.revision++;
    await render();
    expect(services.readReportEvidence).not.toHaveBeenCalled();
    home.visible=true;
    await render();
    expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
    expect(chartPresentation).toHaveBeenCalledOnce();
  }finally{act(()=>tree.unmount());}
});

it('rechecks remote edits and revocation on Activity return without a local event',async()=>{
  const {tree,controller,home,render}=await mountRefresh();
  const total=(accessibilityLabel:string)=>tree.root.findAllByProps({accessibilityLabel});
  try{
    expect(total('195.00 CAD')).toHaveLength(1);
    home.visible=false;
    await render();
    const changed=report({...march,revision:'changed'},today.filter(row=>row.id!=='bar'));
    services.readReportEvidence.mockResolvedValueOnce(JSON.stringify({report:changed}));
    home.visible=true;
    await render();
    expect(total('190.00 CAD')).toHaveLength(1);
    expect(total('195.00 CAD')).toHaveLength(0);
    home.visible=false;
    await render();
    services.readReportEvidence.mockRejectedValueOnce({code:'unauthorized'});
    home.visible=true;
    await render();
    expect(controller.lock).toHaveBeenCalledOnce();
  }finally{act(()=>tree.unmount());}
});

it('retries disconnected evidence on return and excludes the old owner at an equal revision',async()=>{
  const {tree,controller,home,render}=await mountRefresh();
  try{
    const total=()=>tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'});
    services.readReportEvidence.mockRejectedValueOnce(Error('offline'));
    controller.report.revision++;
    await render();
    expect(total()).toHaveLength(1);
    home.visible=false;
    await render();
    services.readReportEvidence.mockClear();
    home.visible=true;
    await render();
    expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
    Object.assign(home.identity,{userId:'other'});
    await render();
    expect(services.readReportEvidence).toHaveBeenCalledTimes(3);
    expect(total()).toHaveLength(0);
  }finally{act(()=>tree.unmount());}
});

it('holds one pull through evidence delivery and keeps authorized spending on disconnect',async()=>{
  const {tree,controller,render}=await mountRefresh();
  try{
    let drop!:(error:Error)=>void;
    services.readReportEvidence.mockImplementationOnce(()=>new Promise((_,reject)=>{drop=reject;}));
    controller.report.revision++;
    await render();
    const pull=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
    expect(pull().refreshing).toBe(true);
    act(()=>pull().onRefresh());
    expect(controller.reload).not.toHaveBeenCalled();
    await act(async()=>drop(Error('offline')));
    expect(pull().refreshing).toBe(false);
    expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
    expect(tree.root.findAllByType('Pressable').some((node:any)=>node.props.accessibilityLabel?.includes('Retry'))).toBe(true);
  }finally{act(()=>tree.unmount());}
});

it('mounts the production Android Pulse, scrubs one day and carries its payment into Activity',async()=>{
  services.readReportEvidence.mockClear();
  const current=report(march,today);
  services.readReportEvidence.mockImplementation(async query=>JSON.stringify({report:query.startDate===march.from?current:report(february,prior)}));
  services.executePulse.mockResolvedValue('{}');
  const state={...freshHome()},openActivity=vi.fn();
  const home={identity:{userId:march.ownerId,ledgerId:march.ledgerId},visible:true,state,update:vi.fn(),openActivity};
  const resource=(data:unknown)=>({current:()=>({phase:'ready',data,message:null}),revision:1});
  const controller={snapshot:resource({accounts:[{id:march.accountIds[0]}],transactions:[],reviews:[]}),
    report:resource({...nativeReport,...march}),previousReport:resource(null),lens:{window:'Month',include:false,source:null}};
  const props={home,dark:true,controller,currencies:['CAD']};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(HomeOutlet,props));});
  const slider=()=>tree.root.findAllByProps({accessibilityRole:'adjustable'})[0];
  expect(slider()).toBeTruthy();
  expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
  act(()=>slider().props.onLayout({nativeEvent:{layout:{width:180}}}));
  for(const [x,day] of [[16,march.from],[164,march.to]]){
    const event={nativeEvent:{pageX:x,pageY:42,locationX:x}};
    act(()=>{slider().props.onTouchStart(event);slider().props.onTouchEnd(event);});
    expect(home.update).toHaveBeenLastCalledWith({day,dayOnly:false});
  }
  act(()=>slider().props.onAccessibilityAction({nativeEvent:{actionName:'decrement'}}));
  expect(home.update).toHaveBeenCalledWith(expect.objectContaining({day:'2026-03-08'}));
  state.day='2026-03-08';
  await act(async()=>tree.update(React.createElement(HomeOutlet,props)));
  for(const accessibilityLabel of ['View payments','See all']){
    act(()=>tree.root.findByProps({accessibilityLabel}).props.onPress());
    expect(openActivity).toHaveBeenLastCalledWith({selection:march,day:'2026-03-08'});
  }
  const labels=tree.root.findAllByType('Pressable').map((node:any)=>node.props.accessibilityLabel);
  expect(labels.some((label:string)=>label?.includes('rail'))).toBe(true);
  act(()=>tree.root.findAllByType('Pressable').find((node:any)=>node.props.accessibilityLabel?.includes('rail')).props.onPress());
  expect(openActivity).toHaveBeenCalledWith(expect.objectContaining({selection:march,paymentId:'rail'}));
  act(()=>tree.root.findAllByType('Pressable').find((node:any)=>node.props.accessibilityLabel?.includes('increase')).props.onPress());
  const visible=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
  expect(visible).toContain('Travel · Mar 8');
  expect(visible).toContain('Travel · Feb 1');
  expect(visible).toContain('Mar 1 – Mar 9 · No payments');
  expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
  act(()=>tree.unmount());
});

it('keeps a weekly table selection and its payment scope on Android',async()=>{
  const {tree,home,render}=await mountRefresh();
  const openActivity=vi.fn();
  const tap=(accessibilityLabel:string)=>act(()=>tree.root.findByProps({accessibilityLabel}).props.onPress());
  try{
    Object.assign(home,{openActivity,update:(change:object)=>Object.assign(home.state,change)});
    home.state.grouping='weekly';
    await render();
    tap('View spending data table');
    const weekly=tree.root.findAllByType('Pressable').find((node:any)=>node.props.accessibilityLabel?.includes('Mar 8 – Mar 9'));
    act(()=>weekly.props.onPress());
    await render();
    const lines=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
    expect(lines).toContain('Mar 8 – Mar 9 · 195.00 CAD');
    for(const label of ['View payments','See all']){
      tap(label);
      expect(openActivity).toHaveBeenLastCalledWith({selection:march,day:'2026-03-08',throughDay:march.to});
    }
    tap('Latest payments');
    await render();
    tap('See all');
    expect(openActivity).toHaveBeenLastCalledWith({selection:march});
  }finally{act(()=>tree.unmount());}
});

it.each([1,2])('keeps neighboring month ticks outside the selected highlight at font scale %s',async fontScale=>{
  const path='../mobile/src/features/pulse/HomeChart';
  const {HomeChart}=await import(path);
  const scope={...march,from:'2025-11-01',to:'2026-12-16'};
  const current=chartSeries(report(scope,today),scope)!;
  const series=chartPresentation({current,previous:null,comparison:null},{...freshHome(),grouping:'monthly',day:scope.from});
  const copy=homeCopy('en',scope);
  let tree:any;
  dimensions.fontScale=fontScale;
  try{
    act(()=>{tree=create(React.createElement(HomeChart,{series,copy,compact:false,dark:false,select:vi.fn()}));});
    act(()=>tree.root.findByType('Canvas').parent.props.onLayout({nativeEvent:{layout:{width:360}}}));
    const labels=tree.root.findAllByType('Text');
    expect(labels.map((node:any)=>node.children.join(''))).toEqual(fontScale===1?['Nov 2025','Jun 2026']:['Nov 2025']);
  }finally{
    dimensions.fontScale=1;
    act(()=>tree.unmount());
  }
});
