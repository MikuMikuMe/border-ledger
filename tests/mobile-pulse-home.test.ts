import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
import {ReducedMotionContext} from '../mobile/src/features/auth/presentationPolicy';
import {march,february,today,prior,purchase,report,mixed,unconverted} from './fixtures/pulse-chart';
import {freshHome} from '../shared/pulse-navigation';
import {report as nativeReport} from './fixtures/mobile-finance';
import {chartPresentation} from '../shared/pulse-home';
import {homeCopy} from '../shared/i18n/pulse-home';
import {chartSeries} from '../shared/spending-series';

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

// The measured box around the drawing.
function plotBox(node:any):any{return node.props.onLayout?node:plotBox(node.parent);}

async function mountRefresh(options:{state?:object;executePulse?:()=>Promise<string>;applyUpdates?:boolean}={}){
  services.readReportEvidence.mockReset().mockImplementation(async query=>JSON.stringify({report:query.startDate===march.from?report(march,today):report(february,prior)}));
  services.executePulse.mockReset().mockImplementation(options.executePulse??(async()=>JSON.stringify({version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]}})));
  const home:any={identity:{userId:march.ownerId,ledgerId:march.ledgerId},visible:true,state:{...freshHome(),...options.state},update:vi.fn()};
  if(options.applyUpdates)home.update.mockImplementation((change:any)=>Object.assign(home.state,change));
  const scrollTo=vi.fn();
  const controller={snapshot:{current:()=>({data:{accounts:[{id:march.accountIds[0]}]}})},
    report:{current:()=>({phase:'ready',data:{...nativeReport,...march}}),revision:1},
    refreshing:false,reload:vi.fn(),lock:vi.fn(),lens:{window:'Month',include:false,source:null}};
  let tree:any;
  const render=(reduced=false)=>act(async()=>{
    const element=React.createElement(ReducedMotionContext.Provider,{value:reduced},
      React.createElement(HomeOutlet,{controller,home,dark:true,currencies:['CAD']}));
    if(tree)tree.update(element);else tree=create(element,{createNodeMock:(node:any)=>node.type==='ScrollView'?{scrollTo}:undefined});
  });
  await render();
  return {tree,controller,render,home,scrollTo};
}

async function mountExchange(){
  timing.mockClear();
  const {tree,home,render}=await mountRefresh();
  home.update.mockImplementation((change:any)=>Object.assign(home.state,change));
  const button=()=>tree.root.findByProps({accessibilityLabel:home.state.mode==='chart'?'Quick look · Chart':'Chart · Quick look'});
  let timestamp=1000;
  const swap=async(reduced=false,elapsed=500)=>{
    timestamp+=elapsed;
    act(()=>button().props.onPress({nativeEvent:{timestamp}}));
    await render(reduced);
  };
  return {tree,home,render,swap,button};
}

describe('Chart exchange happy',()=>{
  it('fits the explanation on short screens and restores the chart on resize',async()=>{
    const path='../mobile/src/features/pulse/HomeChart';
    const {HomeChart}=await import(path);
    const current=chartSeries(report(march,today),march)!;
    const series=chartPresentation({current,previous:null,comparison:null},freshHome());
    const chart=()=>React.createElement(HomeChart,{series,copy:homeCopy('en',march),compact:false,dark:false,select:vi.fn()});
    let tree:any;
    const height=()=>plotBox(tree.root.findByType('Canvas')).props.style.height;
    try{
      dimensions.height=640;
      act(()=>{tree=create(chart());});
      expect(height()).toBe(96);
      dimensions.height=844;
      act(()=>tree.update(chart()));
      expect(height()).toBe(150);
    }finally{
      dimensions.height=844;
      act(()=>tree.unmount());
    }
  });

  it('keeps bare axis labels away from TalkBack, because the chart says each day and amount',async()=>{
    const {tree}=await mountRefresh();
    try{
      const slider=tree.root.findByProps({accessibilityRole:'adjustable'});
      act(()=>plotBox(tree.root.findByType('Canvas')).props.onLayout({nativeEvent:{layout:{width:320}}}));
      const labels=slider.findAllByType('Text').filter((node:any)=>/^\d+$/.test([node.props.children].flat().join('')));
      const hidden=(node:any):boolean=>!!node&&(node.props.importantForAccessibility==='no-hide-descendants'||hidden(node.parent));
      expect(labels.length).toBeGreaterThan(1);
      expect(labels.every(hidden)).toBe(true);
      expect(hidden(slider)).toBe(false);
    }finally{act(()=>tree.unmount());}
  });

  it('names the mode toggle by its target first, then the view it leaves',async()=>{
    const {tree,home,render,button}=await mountExchange();
    try{
      const toggle=button();
      expect(toggle.props.accessibilityLabel).toBe('Quick look · Chart');
      const visible=toggle.findAllByType('Text').filter((node:any)=>!node.props.accessible).map((node:any)=>[node.props.children].flat().join('').replaceAll('\u00a0',' '));
      expect(visible).toContain('Quick look');
      expect(toggle.props.accessibilityLabel?.startsWith('Quick look')).toBe(true);
      act(()=>toggle.props.onPress({nativeEvent:{timestamp:2000}}));
      expect(home.state.mode).toBe('quick_look');
      await render();
      expect(button().props.accessibilityLabel).toBe('Chart · Quick look');
    }finally{act(()=>tree.unmount());}
  });

  it('animates only the plot and keeps the total toggle and unfinished date',async()=>{
    const {tree,home,render,swap,button}=await mountExchange();
    try{
      Object.assign(home.state,{grouping:'weekly',day:'2026-03-08'});
      await render();
      const total=tree.root.findByProps({accessibilityLabel:'195.00 CAD'});
      const toggle=button();
      expect(timing).not.toHaveBeenCalled();
      await swap();
      expect(home.state.mode).toBe('quick_look');
      expect(timing).toHaveBeenCalledOnce();
      const plot=tree.root.findByType('AnimatedView');
      expect(plot.findAllByType('Canvas')).toHaveLength(1);
      expect(tree.root.findAllByType('Canvas')).toHaveLength(2); // with the small line beside the total
      expect(plot.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      expect(timing).toHaveBeenCalledWith(plot.props.style.opacity,{duration:200,toValue:1,useNativeDriver:true});
      expect(plot.props.style.opacity.value).toBeLessThan(1);
      expect(timing.mock.results[0].value.start).toHaveBeenCalledOnce();
      expect(button()).toBe(toggle);
      expect(tree.root.findByProps({accessibilityLabel:'195.00 CAD'})).toBe(total);
      expect(tree.root.findAllByType('TextInput')).toHaveLength(0);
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
      expect(tree.root.findByProps({accessibilityLabel:'Chart · Quick look'})).toBeTruthy();
      expect(timing).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
});

it('closes the choice opened last on Back and leaves only when nothing is open',async()=>{
  const {tree,home,render,swap}=await mountExchange();
  // Android asks the newest handler first and stops at the first true.
  const back=async()=>{let used=false;act(()=>{used=[...backs].reverse().some(handler=>handler());});await render();return used;};
  try{
    expect(await back()).toBe(false);
    home.state.day='2026-03-08';await render();
    await swap();
    const card=tree.root.findAllByType('Pressable').find((node:any)=>/See payments$/.test(node.props.accessibilityLabel??''));
    act(()=>card.props.onPress());
    act(()=>tree.root.findByType('Modal').props.onRequestClose());
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    // Quick look hides the day, so Back must not spend a press on it.
    expect(await back()).toBe(true);
    expect(home.state).toMatchObject({mode:'chart',day:'2026-03-08'});
    expect(await back()).toBe(true);
    expect(home.state.day).toBeUndefined();
    expect(await back()).toBe(false);
    home.state.day='2026-03-08';home.visible=false;await render();
    expect(await back()).toBe(false);
  }finally{act(()=>tree.unmount());}
  expect(backs).toHaveLength(0);
});

it('does not treat a saved Quick look default as a temporary choice',async()=>{
  const {tree,home,render}=await mountExchange();
  try{
    Object.assign(home.state,{mode:'quick_look',defaultApplied:true});await render();
    expect(backs).toHaveLength(0);
  }finally{act(()=>tree.unmount());}
});

describe('Saved mode and scroll restore',()=>{
  it('does not paint the chart before a fresh quick_look default settles',async()=>{
    let release!: (value:string)=>void;
    const pending=new Promise<string>(resolve=>{release=resolve;});
    const {tree,render,home}=await mountRefresh({executePulse:()=>pending,applyUpdates:true});
    try{
      const total=()=>tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'});
      expect(total()).toHaveLength(0);
      expect(tree.root.findAllByType('Canvas')).toHaveLength(0); // the chart canvas is gated and the icons are images
      const skeleton=tree.root.findByProps({testID:'pulse-home-skeleton'});
      expect(skeleton.props.accessibilityRole).toBe('text');
      expect(skeleton.props.accessible).toBe(true);
      expect(skeleton.props.accessibilityLabel).toBe('Loading spending…');
      expect(skeleton.props.accessibilityLiveRegion).toBe('polite');
      expect(skeleton.props.accessibilityState?.busy).toBeFalsy(); // no busy/progressbar trio: TalkBack would expect a percentage
      expect(skeleton.findAllByType('Text').map((node:any)=>[node.props.children].flat().join(''))).not.toContain('Loading spending…');
      await act(async()=>{release(JSON.stringify({version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'quick_look',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]}}));});
      await render();
      expect(home.state.mode).toBe('quick_look');
      expect(home.state.defaultApplied).toBe(true);
      expect(tree.root.findAllByProps({testID:'pulse-home-skeleton'})).toHaveLength(0);
      expect(tree.root.findByProps({accessibilityLabel:'Chart · Quick look'})).toBeTruthy();
      expect(total()).toHaveLength(1);
    }finally{act(()=>tree.unmount());}
  });

  it('settles the fresh mode gate when the preference read fails',async()=>{
    const {tree,home}=await mountRefresh({executePulse:async()=>{throw Error('offline');}});
    try{
      expect(home.state.defaultApplied).toBeFalsy();
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
    }finally{act(()=>tree.unmount());}
  });

  it('shows no phantom filters row, no second loading announcement and keeps the blocks hidden while the skeleton reserves the page',async()=>{
    let release!: (value:string)=>void;
    const pending=new Promise<string>(resolve=>{release=resolve;});
    const {tree}=await mountRefresh({executePulse:()=>pending,applyUpdates:true});
    try{
      const skeleton=tree.root.findByProps({testID:'pulse-home-skeleton'});
      const filters=tree.root.findAllByProps({accessibilityLabel:'Filters',accessibilityRole:'button'});
      expect(filters).toHaveLength(1);
      const announcements=tree.root.findAll((node:any)=>node.props.accessibilityLiveRegion==='polite'&&node.props.accessibilityLabel==='Loading spending…');
      expect(announcements).toHaveLength(1);
      expect(tree.root.findAllByProps({accessibilityLabel:'Loading report'})).toHaveLength(0);
      expect(tree.root.findAllByType('ActivityIndicator')).toHaveLength(0);
      const hidden=skeleton.findAllByType('View').filter((node:any)=>node.props.importantForAccessibility==='no-hide-descendants');
      expect(hidden).toHaveLength(1);
      const styled=skeleton.findAllByType('View').flatMap((node:any)=>Array.isArray(node.props.style)?node.props.style:[node.props.style]).filter(Boolean);
      const heights=styled.map((style:any)=>style.height).filter((h:any)=>typeof h==='number');
      expect(Math.max(...heights)).toBeGreaterThanOrEqual(40); // hero/chart-scale blocks reserve real heights at this font scale
    }finally{
      await act(async()=>{release(JSON.stringify({version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]}}));});
      act(()=>tree.unmount());
    }
  });

  it('keeps the shown spending while a refresh loads, without the skeleton',async()=>{
    const {tree,controller,render}=await mountRefresh();
    try{
      expect(tree.root.findAllByProps({testID:'pulse-home-skeleton'})).toHaveLength(0);
      const settled=controller.report.current();
      controller.report.current=()=>({...settled,phase:'loading'});
      controller.report.revision++;
      await render();
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
      expect(tree.root.findAllByProps({testID:'pulse-home-skeleton'})).toHaveLength(0);
      expect(tree.root.findAllByProps({accessibilityRole:'progressbar'})).toHaveLength(0);
      expect(tree.root.findAllByProps({accessibilityRole:'text'})).toHaveLength(0);
    }finally{act(()=>tree.unmount());}
  });

  it('never jumps to a place the person just scrolled to',async()=>{
    const {tree,render,scrollTo,home}=await mountRefresh({state:{defaultApplied:true}});
    try{
      const reach=()=>act(()=>tree.root.findByType('ScrollView').props.onContentSizeChange(390,1000));
      reach();
      home.state.scroll=320;
      await render();
      reach();
      expect(scrollTo).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('restores a saved scroll offset once after content reaches it',async()=>{
    const {tree,render,scrollTo,home}=await mountRefresh({state:{scroll:240,defaultApplied:true,mode:'quick_look'}});
    try{
      // Otherwise the first tap after a category search only closes the keyboard.
      expect(tree.root.findByType('ScrollView').props.keyboardShouldPersistTaps).toBe('handled');
      const onContentSizeChange=tree.root.findByType('ScrollView').props.onContentSizeChange;
      expect(scrollTo).not.toHaveBeenCalled();
      act(()=>onContentSizeChange(390,100));
      expect(scrollTo).not.toHaveBeenCalled();
      act(()=>onContentSizeChange(390,1000));
      expect(scrollTo).toHaveBeenCalledOnce();
      expect(scrollTo).toHaveBeenCalledWith({y:240,animated:false});
      home.state.scroll=320;
      await render();
      expect(scrollTo).toHaveBeenCalledOnce();
    }finally{act(()=>tree.unmount());}
  });
});

describe('Chart exchange failure',()=>{
  it('keeps the measured trace painted through a rapid pair of swaps',async()=>{
    const {tree,swap,home}=await mountExchange();
    try{
      const plot=tree.root.findByType('AnimatedView');
      const canvas=plot.findByType('Canvas');
      const slider=():any=>plot.findByProps({accessibilityRole:'adjustable'}).props;
      const layout={nativeEvent:{layout:{width:320}}};
      act(()=>{plotBox(canvas).props.onLayout(layout);slider().onLayout(layout);});
      const surfaceHeight=canvas.props.style.height;
      const curves=()=>canvas.findAllByType('Path').map((path:any)=>path.props.path);
      const painted=curves();
      const width=()=>plot.findByType('Canvas').findAllByType('Line')[0].props.p2.x;
      expect(width()).toBe(320);
      await swap();
      expect(width()).toBe(320);
      expect(plot.findByType('Canvas')).toBe(canvas);
      expect(canvas.props.style.height).toBe(surfaceHeight);
      expect(curves()).toEqual(painted);
      const cover=plot.findAllByType('View').find((view:any)=>view.props.style?.height===0).props;
      expect(cover).toMatchObject({style:{height:0,overflow:'hidden'},pointerEvents:'none',importantForAccessibility:'no-hide-descendants'});
      await swap(false,40);
      expect(plot.findByType('Canvas')).toBe(canvas);
      expect(width()).toBe(320);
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
      expect(tree.root.findAllByType('View').some((view:any)=>view.props.style?.height===0&&view.findAllByProps({accessibilityRole:'adjustable'}).length)).toBe(true);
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
    home.state.mode='chart';
    await render();
    expect(tree.root.findByProps({accessibilityLabel:'View payments'})).toBeTruthy();
    expect(chartPresentation).not.toHaveBeenCalled();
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
    expect(services.readReportEvidence).toHaveBeenCalledTimes(4);
    expect(total()).toHaveLength(0);
  }finally{act(()=>tree.unmount());}
});

it('reads the chart beside a refreshing report and shows its new total at an equal revision',async()=>{
  const {tree,controller,render}=await mountRefresh();
  const settled=controller.report.current();
  try{
    services.readReportEvidence.mockClear();
    services.readReportEvidence.mockImplementation(async query=>JSON.stringify({report:query.startDate===march.from?report(march,today.filter(row=>row.id!=='bar')):report(february,prior)}));
    controller.report.current=()=>({...settled,phase:'loading'});
    await render();
    expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
    expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
    controller.report.current=()=>settled;
    controller.report.revision++;
    await render();
    expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
    expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
    expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
  }finally{act(()=>tree.unmount());}
});

it('reads the chart again when a second report replaced the one it was read beside',async()=>{
  const {tree,controller,render}=await mountRefresh();
  const settled=controller.report.current();
  try{
    controller.report.current=()=>({...settled,phase:'loading'});
    await render();
    services.readReportEvidence.mockClear();
    controller.report.current=()=>settled;
    controller.report.revision+=2;
    await render();
    expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
  }finally{act(()=>tree.unmount());}
});

describe('an early chart read that Home never showed',()=>{
  const changed=()=>services.readReportEvidence.mockImplementation(async query=>JSON.stringify({report:query.startDate===march.from?report({...march,revision:'changed'},today.filter(row=>row.id!=='bar')):report(february,prior)}));
  async function leaveDuringRefresh(){
    const mounted=await mountRefresh();
    const {controller,home,render}=mounted,settled=controller.report.current();
    controller.report.current=()=>({...settled,phase:'loading'});
    await render();
    home.visible=false;
    await render();
    controller.report.current=()=>settled;
    controller.report.revision++;
    await render();
    services.readReportEvidence.mockClear();
    return mounted;
  }
  it('is dropped, so returning to Home shows a remote edit',async()=>{
    const {tree,home,render}=await leaveDuringRefresh();
    try{
      changed();
      home.visible=true;
      await render();
      expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
    }finally{act(()=>tree.unmount());}
  });
  it('is dropped, so returning to Home locks after access was revoked',async()=>{
    const {tree,controller,home,render}=await leaveDuringRefresh();
    try{
      services.readReportEvidence.mockRejectedValue({code:'unauthorized'});
      home.visible=true;
      await render();
      expect(controller.lock).toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('is dropped when the period changes away and back during the refresh',async()=>{
    const {tree,controller,render}=await mountRefresh();
    const settled=controller.report.current(),period=(data:object,phase='loading')=>{controller.report.current=()=>({...settled,phase,data:{...settled.data,...data}});};
    try{
      period({});await render();
      period({from:'2026-03-09'});await render();
      changed();
      services.readReportEvidence.mockClear();
      period({},'ready');controller.report.revision++;await render();
      expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
    }finally{act(()=>tree.unmount());}
  });
  it('is dropped when the report it was read beside failed',async()=>{
    const {tree,controller,render}=await mountRefresh();
    const settled=controller.report.current();
    try{
      for(const phase of ['loading','offline']){controller.report.current=()=>({...settled,phase});await render();}
      services.readReportEvidence.mockClear();
      changed();
      controller.report.current=()=>settled;
      controller.report.revision++;
      await render();
      expect(services.readReportEvidence).toHaveBeenCalledTimes(2);
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
    }finally{act(()=>tree.unmount());}
  });
});

it('shows the report totals when the server is older than payment evidence, but not when evidence is invalid',async()=>{
  const {tree,controller,render}=await mountRefresh();
  const texts=()=>tree.root.findAllByType('Text').map((node:any)=>[node.props.children].flat(9).filter((part:unknown)=>typeof part==='string').join('')).join(' | ');
  try{
    services.readReportEvidence.mockResolvedValue(JSON.stringify({report:{currencyTotals:[]}}));
    const settled=controller.report.current(),cad={confirmedMinorUnits:'19500',provisionalMinorUnits:'0',confirmedCount:4,provisionalCount:0};
    controller.report.current=()=>({...settled,data:{...settled.data,currencyTotals:[{...cad,currency:'CAD'}],convertedTotals:cad,
      fx:{...settled.data.fx,complete:true,unavailableSourceCurrencies:[]}}});
    controller.report.revision++;
    await render();
    expect(texts()).not.toContain('Could not load spending');
    expect(texts()).toContain('Period spending');
    expect(texts()).toContain('195.00');
    services.readReportEvidence.mockResolvedValue(JSON.stringify({report:{currencyTotals:[],rows:[]}}));
    controller.report.revision++;
    await render();
    expect(texts()).toContain('Could not load spending');
    expect(texts()).not.toContain('Period spending');
  }finally{act(()=>tree.unmount());}
});

it('opens the highest day and everything that happened on a chosen day',async()=>{
  const {tree,home,render}=await mountRefresh();
  home.openActivity=vi.fn();
  try{
    await render();
    const press=(accessibilityLabel:string)=>act(()=>tree.root.findByProps({accessibilityLabel,accessibilityRole:'button'}).props.onPress());
    press('Highest day · Mar 8 · 205.00\u00a0CAD');
    expect(home.update).toHaveBeenLastCalledWith({day:'2026-03-08',dayOnly:true});
    home.state.day='2026-03-08';home.state.dayOnly=true;
    await render();
    press('All activity on this date');
    expect(home.openActivity).toHaveBeenLastCalledWith({day:'2026-03-08',throughDay:'2026-03-08'});
  }finally{act(()=>tree.unmount());}
});

it('folds a long list of payments without a rate, reaches all of them, and closes it on Back',async()=>{
  const {tree,home,render}=await mountRefresh();
  home.openActivity=vi.fn();
  const missing=['One','Two','Three','Four','Five','Six'].map(name=>purchase('Shop '+name,8800,{currency:'CNY',convertedMinorUnits:null,reason:'rate_unavailable'}));
  services.readReportEvidence.mockImplementation(async query=>JSON.stringify({report:query.startDate===march.from?report({...march,coverage:'unavailable'},missing):report(february,prior)}));
  const all=(label:string)=>tree.root.findAll((node:any)=>node.type==='Pressable'&&String(node.props.accessibilityLabel).startsWith(label));
  try{
    home.visible=false;await render();home.visible=true;await render();
    const fold=()=>all('No exchange rate · 6')[0];
    const back=()=>act(()=>{backs[backs.length-1]?.();});
    // Latest payments below keep their own rows, so only count the rows the notice adds.
    const before=all('Shop').length;
    act(()=>fold().props.onPress());
    expect(all('Shop').length).toBe(before+5);
    const see=all('See all');
    act(()=>see[0].props.onPress());
    expect(home.openActivity).toHaveBeenLastCalledWith({selection:expect.objectContaining({from:march.from})});
    back();
    expect(all('Shop').length).toBe(before);
  }finally{act(()=>tree.unmount());}
});

it('shows every currency total beside the chosen one, and keeps the tabs when it has no spending',async()=>{
  const {tree,controller,home,render}=await mountRefresh({state:{original:true}});
  const settled=controller.report.current();
  services.readReportEvidence.mockImplementation(async query=>{
    const rows=query.startDate===march.from?mixed.filter(row=>!query.currency||row.currency===query.currency):[];
    return JSON.stringify({report:report({...unconverted,from:query.startDate,to:query.endDate,filters:{category:null,currency:query.currency}} as never,rows)});
  });
  controller.report.current=()=>({...settled,data:{...settled.data,reportingCurrency:null}} as never);
  controller.report.revision++;
  try{
    for(const [currency,chosen] of [[undefined,'CAD\u00a0·\u00a0195.00'],['CNY','CNY\u00a0·\u00a088.00'],['USD','USD\u00a0·\u00a00.00']]){
      home.state.currency=currency;
      await act(async()=>tree.update(React.createElement(HomeOutlet,{controller,home,dark:true,currencies:['CAD','CNY','USD']})));
      await act(async()=>{});
      for(const label of ['CAD\u00a0·\u00a0195.00','CNY\u00a0·\u00a088.00','USD\u00a0·\u00a00.00']){
        expect(tree.root.findByProps({accessibilityLabel:label,accessibilityRole:'button'}).props.accessibilityState.selected).toBe(label===chosen);
      }
    }
  }finally{act(()=>tree.unmount());}
});

it('opens any payment of a category, with the report scope only when the report counted it',async()=>{
  const {tree,home,render}=await mountRefresh();
  home.openActivity=vi.fn();
  try{
    await render();
    const {CategorySpending}=await import('../mobile/src/features/finance/CategorySpending');
    const open=tree.root.findByType(CategorySpending).props.onOpen;
    open({id:'rail'});
    expect(home.openActivity).toHaveBeenLastCalledWith({selection:march,paymentId:'rail'});
    open({id:'salary'});
    expect(home.openActivity).toHaveBeenLastCalledWith({selection:undefined,paymentId:'salary'});
  }finally{act(()=>tree.unmount());}
});

async function mountKeySwitch(){
  const mounted=await mountRefresh();
  const {tree,controller,render}=mounted;
  services.readReportEvidence.mockClear();
  let releaseB!:()=>void;
  const heldB=new Promise<void>(resolve=>{releaseB=resolve;});
  let releaseA!:()=>void;
  const heldA=new Promise<void>(resolve=>{releaseA=resolve;});
  const april={from:'2026-04-01',to:'2026-04-09'};
  let bCalls=0,aCalls=0;
  // B = march period, A = april period (different from/to = different key).
  const aprilRows=[purchase('apr',10000,{date:'2026-04-08'})];
  const aprilEvidence=async()=>{
    aCalls++;
    if(aCalls===1)await heldA;
    return JSON.stringify({report:report({...march,...april},aprilRows)});
  };
  const marchEvidence=async()=>{
    bCalls++;
    if(bCalls===1){await heldB;return JSON.stringify({report:report(march,today)});}
    return JSON.stringify({report:report(march,today.filter(row=>row.id!=='bar'))});
  };
  const evidence=async(query:any)=>{
    if(query.startDate===april.from)return aprilEvidence();
    if(query.startDate===march.from)return marchEvidence();
    return JSON.stringify({report:report(february,prior)});
  };
  services.readReportEvidence.mockImplementation(evidence);
  const settledReport=controller.report.current();
  const showPeriod=(period:{from:string;to:string})=>{
    controller.report.current=()=>({...settledReport,data:{...settledReport.data,from:period.from as never,to:period.to as never}});
  };
  const tick=async()=>{await act(async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));});};
  const pullNow=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
  const toBRev2=async()=>{
    controller.report.revision++;
    await render();
    showPeriod(april);
    await render();
    showPeriod(march);
    controller.report.revision++;
    await render();
    await tick();
    await render();
  };
  return {...mounted,releaseA,releaseB,tick,pullNow,toBRev2};
}

describe('fresh Overview load that re-renders mid-read',()=>{
  const total=(tree:any)=>()=>tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'});
  const loading=(tree:any)=>tree.root.findAllByType('Text').some((node:any)=>[node.props.children].flat().join('').includes('Loading spending'));
  // The fresh mount read must survive a same-selection revision bump: the
  // FinanceController notifies (and bumps report.revision) for snapshot and
  // background revalidations while the chart read is in flight. The stuck
  // effect keys on revision, so the bump cancels the only read in flight;
  // its result is dropped and no new read is started for the bumped revision
  // because the effect cleanup already ran. The screen then stays on
  // "Loading spending…" with ready=true and current=undefined forever;
  // only a pull-to-refresh (controller.reload, a new revision) recovers it.
  it('shows the chart when a same-selection revision bump lands during the first read',async()=>{
    // Fresh Overview on a real phone: the FinanceController notifies (and
    // bumps report.revision) more than once while the first chart read is
    // in flight — snapshot load, then report load. Each bump re-runs the
    // useReport effect; the cleanup marks the in-flight read cancelled and
    // the next effect starts a new read. If the last superseding read is
    // slow (cold native bridge / auth refresh holding the shared mutex),
    // the already-settled first result must still reach the screen: today
    // it is dropped by the cancelled flag, leaving ready=true,
    // current=undefined and "Loading spending…" forever until the user
    // pulls to refresh (controller.reload bumps revision again).
    const {tree,controller,render}=await mountRefresh();
    try{
      services.readReportEvidence.mockClear();
      let release!:()=>void;
      const held=new Promise<void>(resolve=>{release=resolve;});
      let first=true;
      services.readReportEvidence.mockImplementation(async query=>{
        if(first){first=false;await held;return JSON.stringify({report:report(march,today)});}
        // The superseding read has not settled yet when we assert.
        return new Promise<string>(()=>{});
      });
      controller.report.revision++;
      await render();
      controller.report.revision++;
      await render();
      release();
      await act(async()=>{await held;});
      await act(async()=>{await new Promise(r=>setImmediate(r));});
      await render();
      expect(total(tree)()).toHaveLength(1);
      expect(loading(tree)).toBe(false);
    }finally{act(()=>tree.unmount());}
  });
  // The chart read must settle even when only an optional branch hangs:
  // the unconverted-lane totals read (currency:null) or the original-lane
  // re-read must not hold the main converted chart hostage.
  it('shows the converted chart when the optional original-lane re-read never settles',async()=>{
    // Unconverted amounts (no reporting currency) with more than one lane go
    // through readOriginalLane, which re-reads the chosen currency. If that
    // optional trip fails (offline / cold bridge), readHome must still show
    // the first chart instead of blanking Home on "Loading spending…".
    // (A trip that merely hangs forever cannot be raced without a timer;
    // the phone hang is the cancelled-effect drop above, not this branch.)
    const {tree,controller,render}=await mountRefresh();
    try{
      services.readReportEvidence.mockClear();
      let laneRead=false;
      const settled=controller.report.current();
      controller.report.current=()=>({...settled,data:{...settled.data,reportingCurrency:null} as never});
      services.readReportEvidence.mockImplementation(async query=>{
        // The original-lane re-read asks for one currency; that trip fails.
        if(query.currency&&!laneRead){laneRead=true;throw Error('offline');}
        if(query.startDate===march.from){
          const period={...unconverted,from:march.from,to:march.to,accountIds:[...march.accountIds],filters:{category:null,currency:null}};
          return JSON.stringify({report:report(period as never,mixed)});
        }
        const period={...unconverted,from:february.from,to:february.to,accountIds:[...march.accountIds],filters:{category:null,currency:null}};
        return JSON.stringify({report:report(period as never,[])});
      });
      controller.report.revision++;
      await act(async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));});
      await render();
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'}).length).toBeGreaterThan(0);
    }finally{act(()=>tree.unmount());}
  });
  // The saved-default gate must settle when Home is hidden mid-read and shown
  // again: hiding must not cancel the only settle, leaving "Loading spending…"
  // painted over an otherwise ready chart forever. The phone shows the saved
  // mode only after this gate settles; a cold preference read that finishes
  // while the tab is being covered (deferred visibility) must still settle.
  // PR #157 review: a superseded read must never overwrite a newer settled
  // chart. If rev 2 settles first and rev 1 resolves afterwards, the old
  // closure still thinks nothing is shown and writes stale rev-1 data at
  // revision 1, leaving useChartRefresh pending forever (spinner, no read).
  it('keeps the newer chart when an older read resolves after it',async()=>{
    // Rev 1's whole readHome is held on its first bridge call; rev 2 settles
    // first with changed data (bar dropped: 190.00). When rev 1 then resolves
    // with the old 195.00 it must not overwrite rev 2 (stale write at
    // revision 1 would also strand the refresh spinner pending forever).
    const {tree,controller,render}=await mountRefresh();
    try{
      services.readReportEvidence.mockClear();
      let releaseOld!:()=>void;
      const heldOld=new Promise<void>(resolve=>{releaseOld=resolve;});
      let calls=0;
      services.readReportEvidence.mockImplementation(async query=>{
        calls++;
        if(calls===1){await heldOld;return JSON.stringify({report:report(march,today)});}
        if(query.startDate===march.from)return JSON.stringify({report:report(march,today.filter(row=>row.id!=='bar'))});
        return JSON.stringify({report:report(february,prior)});
      });
      controller.report.revision++;
      await render();
      controller.report.revision++;
      await render();
      await act(async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));});
      await render();
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      releaseOld();
      await act(async()=>{await heldOld;});
      await act(async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));});
      await render();
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      const pull=tree.root.findByType('ScrollView').props.refreshControl.props;
      expect(pull.refreshing).toBe(false);
    }finally{act(()=>tree.unmount());}
  });
  it('keeps the newer chart when an older read rejects after it',async()=>{
    // Same order, but rev 1's held read rejects after rev 2 succeeded: the
    // stale failure must not blank the good chart or add an error link.
    const {tree,controller,render}=await mountRefresh();
    try{
      services.readReportEvidence.mockClear();
      let dropOld!:()=>void;
      const heldOld=new Promise<void>(resolve=>{dropOld=resolve;});
      let calls=0;
      services.readReportEvidence.mockImplementation(async query=>{
        calls++;
        if(calls===1){await heldOld;throw Error('offline');}
        if(query.startDate===march.from)return JSON.stringify({report:report(march,today.filter(row=>row.id!=='bar'))});
        return JSON.stringify({report:report(february,prior)});
      });
      controller.report.revision++;
      await render();
      controller.report.revision++;
      await render();
      await act(async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));});
      await render();
      // The newer chart is on screen before the older read rejects.
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      dropOld();
      await act(async()=>{await heldOld;});
      await act(async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));});
      await render();
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      // No error/retry link over the good chart from the stale failure.
      const texts=tree.root.findAllByType('Text').map((n:any)=>[n.props.children].flat().join(''));
      expect(texts.some((t:string)=>t.includes('Could not load spending'))).toBe(false);
    }finally{act(()=>tree.unmount());}
  });
  // PR #157 review 2: settled tracking must be key-aware. Sequence: key B
  // rev 1 read slow (held); user switches to key A (read held); back to B
  // with a revision bump and B rev 2 settles (190.00 shown); then A's late
  // read settles; then B rev 1 settles with old 195.00. With a single
  // {key,revision} slot A's settle overwrites B's entry, so B rev 1 is no
  // longer stale and writes 195.00 at revision 1 over the rev-2 chart,
  // stranding the refresh spinner pending forever.
  it('keeps the newer key chart when an older key read settles in between',async()=>{
    const mounted=await mountKeySwitch();
    const {tree,releaseA,releaseB,tick,pullNow}=mounted;
    try{
      await mounted.toBRev2();
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      expect(pullNow().refreshing).toBe(false);
      releaseA();
      await tick();
      await mounted.render();
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      expect(pullNow().refreshing).toBe(false);
      releaseB();
      await tick();
      await mounted.render();
      expect(tree.root.findAllByProps({accessibilityLabel:'190.00 CAD'})).toHaveLength(1);
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      expect(pullNow().refreshing).toBe(false);
    }finally{act(()=>tree.unmount());}
  });
  // PR #157 review: a preference read that finishes while Home is hidden
  // never applies (readDefault's own active flag is false after the hide
  // cleanup closed the session). Recording it as settled must not suppress
  // a fresh read on show: the saved Quick look default must still land.
  it('applies a saved Quick look default that finished while Home was hidden',async()=>{
    let release!: (value:string)=>void;
    const pending=new Promise<string>(resolve=>{release=resolve;});
    const read={version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'quick_look',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]}};
    let calls=0;
    const {tree,home,render}=await mountRefresh({executePulse:async()=>{calls++;return calls===1?pending:JSON.stringify(read);},applyUpdates:true});
    try{
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      home.visible=false;
      await render();
      await act(async()=>{release(JSON.stringify(read));});
      await act(async()=>{await new Promise(r=>setImmediate(r));});
      home.visible=true;
      await render();
      await act(async()=>{await new Promise(r=>setImmediate(r));});
      await render();
      expect(home.state.mode).toBe('quick_look');
      expect(home.state.defaultApplied).toBe(true);
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
    }finally{act(()=>tree.unmount());}
  });
  // PR #157 review: a preference read that never settles after a hide must
  // not hang the gate forever when Home shows again: showing starts a fresh
  // read that settles on its result (or failure).
  it('restarts the default read on show when the hidden read never settles',async()=>{
    const read={version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]}};
    let calls=0;
    const {tree,home,render}=await mountRefresh({executePulse:async()=>{calls++;return calls===1?new Promise<string>(()=>{}):JSON.stringify(read);},applyUpdates:true});
    try{
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      home.visible=false;
      await render();
      home.visible=true;
      await render();
      await act(async()=>{await new Promise(r=>setImmediate(r));});
      await render();
      expect(calls).toBeGreaterThanOrEqual(2);
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
      expect(home.state.defaultApplied).toBe(true);
    }finally{act(()=>tree.unmount());}
  });
  it('settles the default gate when Home hides and returns during the preference read',async()=>{
    let release!: (value:string)=>void;
    const pending=new Promise<string>(resolve=>{release=resolve;});
    const {tree,home,render}=await mountRefresh({executePulse:()=>pending,applyUpdates:true});
    try{
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      // Cover Home while the preference read is in flight (deferred value lags
      // the tab switch), then show it again before the read settles.
      home.visible=false;
      await render();
      home.visible=true;
      await render();
      await act(async()=>{await new Promise(r=>setImmediate(r));});
      // Still gated on the pending preference read.
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(0);
      await act(async()=>{release(JSON.stringify({version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]}}));});
      await act(async()=>{await new Promise(r=>setImmediate(r));});
      await render();
      expect(tree.root.findAllByProps({accessibilityLabel:'195.00 CAD'})).toHaveLength(1);
      expect(loading(tree)).toBe(false);
      expect(home.state.defaultApplied).toBe(true);
    }finally{act(()=>tree.unmount());}
  });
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
  act(()=>tree.root.findAllByType('Pressable').find((node:any)=>node.props.accessibilityLabel?.startsWith('Taxi difference')).props.onPress());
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
    tap('See spending as a table');
    const weekly=tree.root.findAllByType('Pressable').find((node:any)=>node.props.accessibilityLabel?.includes('Mar 8 – Mar 9'));
    act(()=>weekly.props.onPress());
    await render();
    const lines=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
    expect(lines).toContain('Mar 8 – Mar 9 · 195.00\u00a0CAD');
    for(const label of ['View payments','See all']){
      tap(label);
      expect(openActivity).toHaveBeenLastCalledWith({selection:march,day:'2026-03-08',throughDay:march.to});
    }
    expect(tree.root.findAllByProps({accessibilityLabel:'All activity for these dates'}).length).toBeGreaterThan(0);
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
    act(()=>{tree=create(React.createElement(HomeChart,{series,copy,dark:false,select:vi.fn()}));});
    act(()=>plotBox(tree.root.findByType('Canvas')).props.onLayout({nativeEvent:{layout:{width:360}}}));
    const all=()=>tree.root.findAllByType('Text');
    const labels=all().filter((node:any)=>node.parent.props.style.opacity===1);
    expect(labels.map((node:any)=>node.children.join(''))).toEqual(fontScale===1?['Jun 2026','Nov 2025']:['Nov 2025']);
    // Scrubbing must only move and rename labels. New views for each day were late on a 2021 phone.
    const before=all().length,drawing=tree.root.findByType('Canvas').props.children;
    act(()=>tree.root.findByProps({accessibilityRole:'adjustable'}).props.onResponderGrant({nativeEvent:{locationX:180}}));
    expect(all()).toHaveLength(before);
    // The curves are not drawn again either. Only the marker over them moves.
    expect(tree.root.findByType('Canvas').props.children).toBe(drawing);
  }finally{
    dimensions.fontScale=1;
    act(()=>tree.unmount());
  }
});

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
      services.readReportEvidence.mockClear();
      services.readReportEvidence.mockImplementation(()=>new Promise<string>(()=>{}));
      controller.lens={...controller.lens,window:'Week'};
      await render();
      expect(totalOf(tree)).toHaveLength(0);
      const pull=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
      act(()=>pull().onRefresh());
      expect(controller.reload).toHaveBeenCalledTimes(1);
      services.readReportEvidence.mockImplementation(marchEvidence);
      controller.report.revision++;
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
      const settled=controller.report.current();
      controller.report.current=()=>({...settled,data:null} as never);
      await render();
      expect(skeletonOf(tree)).toHaveLength(0);
      const spinner=tree.root.findAllByType('ActivityIndicator');
      expect(spinner).toHaveLength(1);
      expect(spinner[0].props.accessibilityLabel).toBe('Loading report');
      const pull=()=>tree.root.findByType('ScrollView').props.refreshControl.props;
      act(()=>pull().onRefresh());
      expect(controller.reload).toHaveBeenCalledTimes(1);
    }finally{act(()=>tree.unmount());}
  });
});
