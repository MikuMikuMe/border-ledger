import {createRequire} from 'node:module';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {installArrivalMotion} from '../mobile/src/features/finance/arrivalModule';
import {ReducedMotionContext} from '../mobile/src/features/auth/presentationPolicy';
import {renderNativeList} from './helpers/render-native-list';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  StyleSheet:{create:(v:unknown)=>v},View:'View',Text:'Text',Pressable:'Pressable',FlatList:renderNativeList,
  Platform:{OS:'android'},useWindowDimensions:()=>({width:390,height:844,fontScale:1}),
  AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,
  Alert:{alert:vi.fn()},TextInput:'TextInput',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',
  ActivityIndicator:'ActivityIndicator',ScrollView:'ScrollView',RefreshControl:'RefreshControl',
}));
const arrivals=await import('../mobile/src/features/finance/Arrivals');
const {useArrivalRows,ArrivalRow,ActivityArrivalList,ArrivalAnnouncement}=arrivals;
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});

type Row={id:string;amount:number};
const row=(id:string,amount=1):Row=>({id,amount});

// A stand-in for Reanimated with the same surface the lists use, named the way the real module is.
const reanimated=vi.hoisted(()=>{
  const calls: {kind:string;name?:string;args?:unknown[];config?:Record<string,unknown>}[]=[];
  const View=(props:Record<string,unknown>)=>React.createElement('AnimatedView',props,props.children as React.ReactNode);
  const FlatList=(props:Record<string,unknown>)=>React.createElement(renderNativeList as never,props);
  return {
    calls,
    module:{
      View,
      FlatList,
      Easing:{bezier:(a:number,b:number,c:number,d:number)=>({bezier:[a,b,c,d]}),out:(fn:unknown)=>fn,quad:(value:number)=>value*value},
      ReduceMotion:{System:'system'},
      useSharedValue:(value:unknown)=>({value}),
      useAnimatedStyle:(build:()=>unknown)=>build(),
      withTiming:(value:unknown,config:Record<string,unknown>)=>{reanimated.calls.push({kind:'withTiming',config});return {kind:'withTiming',value,config};},
      entering:{kind:'entering'},
      exiting:{kind:'exiting'},
      gliding:{kind:'gliding'},
    },
  };
});

function Rows({rows,viewKey,reason,reduced,same}:{rows:Row[];viewKey:string;reason?:any;reduced:boolean;same?:(a:Row,b:Row)=>boolean}){
  const state=useArrivalRows({rows,viewKey,reason,same});
  return React.createElement(React.Fragment,null,
    React.createElement(ActivityArrivalList,{...state.handlers,data:state.rows,keyExtractor:(item:Row)=>item.id,
      maintainVisibleContentPosition:{minIndexForVisible:0},
      onViewableItemsChanged:state.onViewableItemsChanged,viewabilityConfig:state.viewabilityConfig,
      itemLayoutAnimation:state.animateLayout&&!reduced?reanimated.module.gliding:undefined,
      renderItem:({item}:{item:Row})=>React.createElement(ArrivalRow,{motion:state.motion(item.id),layout:state.animateLayout,reduced,dark:false},
        React.createElement('Text',null,item.id+' '+item.amount))}),
    React.createElement(ArrivalAnnouncement,{announcement:state.announcement}));
}
function Harness(props:{rows:Row[];viewKey:string;reason?:any;reduced?:boolean;same?:(a:Row,b:Row)=>boolean}){
  return React.createElement(ReducedMotionContext.Provider,{value:props.reduced??false},
    React.createElement(Rows,{rows:props.rows,viewKey:props.viewKey,reason:props.reason,reduced:props.reduced??false,same:props.same}));
}

let tree:any;
beforeEach(()=>{reanimated.calls.length=0;installArrivalMotion(reanimated.module as never);});
afterEach(()=>{act(()=>tree?.unmount());tree=undefined;installArrivalMotion(null);});
function show(rows:Row[],options:{viewKey?:string;reason?:any;reduced?:boolean;same?:(a:Row,b:Row)=>boolean}={}){
  const {viewKey='activity',reason,reduced=false,same}=options;
  const element=React.createElement(Harness,{rows,viewKey,reason,reduced,same});
  if(tree)act(()=>tree.update(element));else act(()=>{tree=create(element);});
}
const animated=()=>tree.root.findAllByType('AnimatedView').map((node:any)=>{
  const label=node.findAllByType('Text').map((text:any)=>text.children.join('')).join('');
  return {entering:node.props.entering,exiting:node.props.exiting,layout:node.props.layout,text:label.startsWith('new')?'new':'other'};
});
const list=()=>tree.root.findByType(renderNativeList).props;
const visibleText=()=>tree.root.findAllByType('Text').map((node:any)=>node.children.join('')).join('|');

describe('Android row arrivals',()=>{
  it('does not animate the first load, a filter, search, period, page or load more',()=>{
    show([row('a'),row('b')]);
    expect(animated().every((node:any)=>!node.entering&&!node.exiting)).toBe(true);
    expect(list().itemLayoutAnimation).toBeUndefined();
    show([row('a'),row('b'),row('c')],{viewKey:'activity',reason:'load-more'});
    expect(list().itemLayoutAnimation).toBeUndefined();
    expect(animated().some((node:any)=>node.entering)).toBe(false);
    show([row('c'),row('a')],{viewKey:'search:foo',reason:'search'});
    expect(animated().some((node:any)=>node.entering)).toBe(false);
  });

  it('opens a new row from zero height with the selection wash and keeps the list a FlatList',()=>{
    show([row('a')]);
    show([row('new-1'),row('a')],{viewKey:'activity',reason:'refresh'});
    const nodes=animated();
    expect(nodes.find((node:any)=>node.text==='new').entering).toEqual({kind:'entering'});
    // Behind the new row sits the Selection colour from the palette (light selection #DFF2EC).
    const washes=tree.root.findAllByType('AnimatedView').filter((node:any)=>JSON.stringify(node.props.style).includes('DFF2EC'));
    expect(washes).toHaveLength(1);
    expect(reanimated.calls.some(call=>call.kind==='withTiming'&&(call as any).config?.duration===1000)).toBe(true);
    // The staying row only glides, never opens again.
    expect(nodes.filter((node:any)=>node.text==='other'&&node.entering).length).toBe(0);
    expect(list().data.map((item:Row)=>item.id)).toEqual(['new-1','a']);
    expect(list().maintainVisibleContentPosition).toEqual({minIndexForVisible:0});
    expect(visibleText()).toContain('1 new payment');
  });

  it('closes the space of a gone row and glides it out',()=>{
    vi.useFakeTimers();
    try{
      show([row('a'),row('b')]);
      show([row('a')],{viewKey:'activity',reason:'refresh'});
      // The gone row stays for its exit animation until it ends.
      expect(visibleText()).toContain('b 1');
      const nodes=animated();
      expect(nodes.some((node:any)=>node.exiting)).toBe(true);
      act(()=>{vi.advanceTimersByTime(400);});
      expect(visibleText()).not.toContain('b 1');
    }finally{vi.useRealTimers();}
  });

  it('replaces a changed amount in a staying row without movement',()=>{
    show([row('a',100)]);
    show([row('a',150)],{viewKey:'activity',reason:'refresh',same:(a:Row,b:Row)=>a.amount===b.amount});
    expect(list().itemLayoutAnimation).toBeUndefined();
    expect(animated().every((node:any)=>!node.entering&&!node.exiting)).toBe(true);
    expect(visibleText()).toContain('a 150');
  });

  it('adds no movement under reduce motion; the row is just there',()=>{
    show([row('a')],{viewKey:'activity',reason:undefined,reduced:true});
    show([row('new-1'),row('a')],{viewKey:'activity',reason:'refresh',reduced:true});
    expect(animated().every((node:any)=>!node.entering&&!node.exiting)).toBe(true);
    expect(list().itemLayoutAnimation).toBeUndefined();
    expect(visibleText()).toContain('new-1 1');
  });

  it('adds at most the visible rows when 200 rows arrive',()=>{
    show([row('a')]);
    act(()=>{list().onViewableItemsChanged({viewableItems:[{item:row('a'),isViewable:true},{item:null,isViewable:false}]});});
    show([...Array.from({length:200},(_,index)=>row('new-'+index)),row('a')],{viewKey:'activity',reason:'refresh'});
    // With only "a" on screen before, rows near that place animate; the rest simply appear.
    const opening=animated().filter((node:any)=>node.entering).length;
    expect(opening).toBeGreaterThan(0);
    expect(opening).toBeLessThanOrEqual(6);
    expect(list().data).toHaveLength(201);
  });

  it('shows a second refresh during the first animation without another animation',()=>{
    vi.useFakeTimers();
    try{
      show([row('a')]);
      show([row('new-1'),row('a')],{viewKey:'activity',reason:'refresh'});
      show([row('new-2'),row('new-1'),row('a')],{viewKey:'activity',reason:'refresh'});
      expect(visibleText()).toContain('new-2 1');
      expect(animated().some((node:any)=>node.entering)).toBe(false);
    }finally{vi.useRealTimers();}
  });

  it('waits for a finger or a fling on the list before changing rows',()=>{
    show([row('a')]);
    act(()=>{list().onTouchStart();});
    show([row('new-1'),row('a')],{viewKey:'activity',reason:'refresh'});
    // The old row is still the one under the finger.
    expect(visibleText()).not.toContain('new-1 1');
    expect(animated().some((node:any)=>node.entering)).toBe(false);
    act(()=>{list().onTouchEnd();});
    expect(visibleText()).toContain('new-1 1');
    // The same holds while the list still scrolls: a preview row never swaps under a finger.
    act(()=>{list().onScrollBeginDrag();});
    show([row('new-2'),row('new-1'),row('a')],{viewKey:'activity',reason:'refresh'});
    expect(visibleText()).not.toContain('new-2 1');
    act(()=>{list().onMomentumScrollEnd();});
    expect(visibleText()).toContain('new-2 1');
  });

  it('gives the arriving row its entrance, the wash and the glide to stay visible while the finger is down',()=>{
    act(()=>{show([row('a')]);});
    const before=tree.root.findAllByType('AnimatedView').length;
    act(()=>{show([row('new-1'),row('a')],{viewKey:'activity',reason:'refresh'});});
    expect(tree.root.findAllByType('AnimatedView').length).toBeGreaterThan(before);
  });
});

const {ReviewView}=await import('../mobile/src/features/details/DetailsViews');
describe('Android Review alerts',()=>{
  const alertBase={eventId:'alert-1',eventType:'purchase_notice',state:'needs_review',countedMoney:{currency:'CAD',amountMinor:'1299'},reportingDate:'2026-10-16',revision:7,reasonCodes:['POSSIBLE_DUPLICATE'],sourceEvidence:{sourceProfileId:'boc',parserVersion:'1',eventTimeBasis:'notification_posted',capturedAt:'2026-10-16T12:00:00Z',notificationPostedAt:null,bankReference:'REF1',merchant:'Fixture merchant',eventMoney:null},provenance:[{sourceKind:'capture',sourceId:'source_1',basis:'notification',revision:1}],affectedMoney:{currency:'CAD',amountMinor:'1299'},candidates:[],links:[],linkAction:null,linkDisabledReason:null,transactionId:null,annotation:null,annotationDisabledReason:null};
  const alert=(id:string,overrides:Record<string,unknown>={})=>({...alertBase,eventId:id,...overrides});
  const actions={onRetry:()=>{},onLoadMore:()=>{},onOpen:()=>{},onClose:()=>{},onResolve:()=>{},onSave:()=>{},onDraft:()=>{}};
  const mutation={blocked:false,status:'ready'};
  function review(items:unknown[],reduced=false,extra:Record<string,unknown>={}){
    const element=React.createElement(ReducedMotionContext.Provider,{value:reduced},
      React.createElement(ReviewView,{...actions,dark:false,state:{phase:'ready',data:{items,nextCursor:null,limit:50},message:null},selected:null,mutation,housekeeping:null,...extra}));
    if(tree)act(()=>tree.update(element));else act(()=>{tree=create(element);});
  }
  const reviewRows=()=>tree.root.findAll((node:any)=>node.type==='Pressable'&&String(node.props.accessibilityLabel).startsWith('Review ')).map((node:any)=>node.props.accessibilityLabel);
  const reviewAnimated=()=>tree.root.findAllByType('AnimatedView').map((node:any)=>({entering:node.props.entering,exiting:node.props.exiting,layout:node.props.layout,text:(()=>{const press=node.findAllByType('Pressable')[0];return String(press?.props.accessibilityLabel??'');})()}));
  const reviewText=()=>tree.root.findAllByType('Text').map((node:any)=>node.children.join('')).join('|');
  const reviewList=()=>tree.root.findAll((node:any)=>node.type==='View'&&node.props.onTouchStart&&node.props.onMomentumScrollEnd)[0].props;

  it('does not animate the first load or returning with the same alerts',()=>{
    review([alert('a'),alert('b')]);
    // Each alert sits in an animated row wrapper even when nothing moves.
    expect(reviewAnimated().length).toBe(2);
    expect(reviewAnimated().some((node:any)=>node.entering||node.exiting)).toBe(false);
    review([alert('a'),alert('b')]);
    expect(reviewAnimated().some((node:any)=>node.entering||node.exiting)).toBe(false);
    expect(reviewText()).not.toContain('new alert');
  });

  it('opens a new alert after refresh with the entrance and the selection wash, beside the unchanged alert',()=>{
    review([alert('a')]);
    review([alert('new-1'),alert('a')]);
    const animated=reviewAnimated();
    // The new alert is first in the pending queue: it opens, the unchanged alert does not.
    expect(animated[0]?.entering).toBeTruthy();
    expect(animated[1]?.entering).toBeUndefined();
    expect(reviewRows().length).toBe(2);
    expect(reviewText()).toContain('1 new alert');
    expect(reanimated.calls.some(call=>call.kind==='withTiming'&&call.config?.duration===1000)).toBe(true);
  });

  it('closes a removed alert row and fades it out, and leaves review with no change on reduced motion',()=>{
    vi.useFakeTimers();
    try{
      review([alert('a'),alert('b')]);
      review([alert('a')]);
      expect(reviewAnimated().some((node:any)=>node.exiting)).toBe(true);
      act(()=>{vi.advanceTimersByTime(400);});
      expect(reviewRows().length).toBe(1);
    }finally{vi.useRealTimers();}
    review([alert('a')],true);
    review([alert('new-1'),alert('a')],true);
    expect(reviewAnimated().some((node:any)=>node.entering||node.exiting)).toBe(false);
    expect(reviewRows()).toHaveLength(2);
  });

  it('adds several new alerts together as one calm batch and speaks one count',()=>{
    vi.useFakeTimers();
    try{
      review([alert('a')]);
      review([alert('new-1'),alert('new-2'),alert('new-3'),alert('a')]);
      const opening=reviewAnimated().filter((node:any)=>node.entering);
      expect(opening.length).toBeGreaterThanOrEqual(1);
      expect(opening.length).toBeLessThanOrEqual(6);
      expect(reviewText()).toContain('3 new alerts');
    }finally{vi.useRealTimers();}
  });

  it('waits while a finger is on the review list and changes only after it lifts',()=>{
    vi.useFakeTimers();
    try{
      review([alert('a')]);
      act(()=>{reviewList().onTouchStart();});
      review([alert('new-1'),alert('a')]);
      // The old queue stays under the finger until it lifts.
      expect(reviewText()).not.toContain('new-1');
      expect(reviewAnimated().some((node:any)=>node.entering)).toBe(false);
      act(()=>{reviewList().onTouchEnd();});
      expect(reviewRows().length).toBe(2);
    }finally{vi.useRealTimers();}
  });

  it('still renders the same rows and count with no motion module injected',()=>{
    installArrivalMotion(null);
    review([alert('a'),alert('b')]);
    expect(reviewRows()).toHaveLength(2);
    expect(reviewText()).toContain('Needs a decision · 2');
  });
});
