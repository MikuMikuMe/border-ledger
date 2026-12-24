import {createRequire} from 'node:module';
import {expect,it,vi} from 'vitest';
import {march,february,report,purchase} from './fixtures/pulse-chart';
import {AskThread} from '../shared/ask-thread';
import {chartSeries} from '../shared/spending-series';
import {askServer,spoken} from './helpers/ask-server';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const dismiss=vi.hoisted(()=>vi.fn());
const ports=vi.hoisted(()=>({execute:vi.fn(),executePulse:vi.fn(),readReportEvidence:vi.fn(),readModeView:vi.fn(),readReporting:async()=>({reportingTimezone:'America/Toronto'})}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Alert:{alert:(_t:string,_m:string,buttons:{text?:string;onPress?:()=>void}[])=>{buttons?.find(b=>b.text==='Allow')?.onPress?.();}},
  TurboModuleRegistry:{getEnforcing:()=>ports},findNodeHandle:()=>null,AppState:{currentState:'active',addEventListener:()=>({remove(){}})},
  Keyboard:{addListener:()=>({remove(){}}),metrics:()=>null,dismiss},Dimensions:{get:()=>({height:768})},
  NativeModules:{},Platform:{OS:'android'},Image:'Image',Text:'Text',View:'View',Switch:'Switch',Pressable:'Pressable',TextInput:'TextInput',
  ScrollView:'ScrollView',KeyboardAvoidingView:'KeyboardAvoidingView',Linking:{openURL:vi.fn()},RefreshControl:'RefreshControl',Modal:'Modal',StyleSheet:{create:(v:unknown)=>v},useWindowDimensions:()=>({width:390,fontScale:1}),
}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
const path='../mobile/qa/public-pulse.js';
const {createPublicProbe}=await import(path);
const {AnalysisScreen}=await import('../mobile/src/screens/AnalysisScreen');
const {RouteRefreshFrame,RouteScroll}=await import('../mobile/src/components/ui/RouteRefresh');
const {AskLedger}=await import('../mobile/src/features/budget/AskLedger');
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});

const question='Ask about your spending';
const person={userId:'ux-user',ledgerId:'ux-ledger'};
const shop='Public shop name';
const settings=(revision:string)=>JSON.stringify({configurations:[{provider:'openai',revision,model:'fixture',sharingConfirmed:true}],detailedTransactions:false});
const pulseSettings=(revision:string,sharing:{provider:string;configurationRevision:string;merchantSummary:boolean;transactionDetails:boolean}[],profileRevision=1)=>({version:1,operation:'read',settings:{userId:'ux-user',ledgerId:'ux-ledger',revision:profileRevision,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:sharing.map(row=>({...row,configurationRevision:revision})),memory:[]}});
const savedSharing=(revision:string)=>[{provider:'openai',configurationRevision:revision,merchantSummary:true,transactionDetails:true}];
function pulseReplyLocal(body:string,revision:string){
  const sent=JSON.parse(body) as {operation:string;change?:{sharing:unknown}};
  if(sent.operation==='read')return JSON.stringify(pulseSettings(revision,savedSharing(revision)));
  if(sent.operation==='edit')return JSON.stringify({version:1,operation:'edit',settings:{...pulseSettings(revision,savedSharing(revision),2).settings,sharing:[sent.change?.sharing]}});
  return body;
}

function route(userId='ux-user',budget=false){
  const identity={userId,ledgerId:'ux-ledger'};
  const selection={...march,ownerId:userId,ledgerId:identity.ledgerId};
  const evidence=budget?{selection:{...selection,filters:{category:'Travel',currency:null}},periodKey:'month',budgetMode:'tracking',budgetRevision:5}:{selection};
  return React.createElement(RouteRefreshFrame,{dark:false,header:()=>null,scrollRef:React.createRef()},
    React.createElement(AnalysisScreen,{dark:false,identity,evidence,scrollToTop(){}}));
}

// With a server, questions for the AI go to it. The key is the one that its consent is for.
async function mount({budget=false,server}:{budget?:boolean;server?:ReturnType<typeof askServer>}={}){
  const send=createPublicProbe({id:'comparison-ask-refresh'});
  const revision=server?'c1':'r1';
  ports.execute.mockReset().mockResolvedValue(settings(revision));
  ports.executePulse.mockReset().mockImplementation(async(body:string)=>{
    if(server)return JSON.stringify(await server.send(JSON.parse(body)));
    const operation=JSON.parse(body).operation;
    if(operation==='read'||operation==='edit')return pulseReplyLocal(body,revision);
    return send(body);
  });
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(route(undefined,budget));});
  const fields=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label});
  const control=(label:string)=>fields(label)[0].props;
  const type=(label:string,value:string)=>act(()=>control(label).onChangeText(value));
  const press=(label:string)=>act(async()=>control(label).onPress());
  const refresh=()=>tree.root.findByType('ScrollView').props.refreshControl.props.onRefresh();
  return {tree,fields,control,type,press,refresh};
}

it('reveals the selected payment in its route on return and ignores a detached measurement',async()=>{
  const context={identity:{userId:march.ownerId,ledgerId:march.ledgerId},evidence:{selection:march,day:'2026-03-08'}};
  const data=report(march,Array.from({length:8},(_,i)=>purchase('payment-'+i,100)));
  ports.readReportEvidence.mockResolvedValue(JSON.stringify({report:data}));
  const thread=new AskThread(context,{read:async()=>chartSeries(data,march),send:vi.fn()},vi.fn());
  await thread.ask('What changed?');
  await thread.ask('How much did I spend?');
  thread.remember(thread.turns[1],'payment-7');
  const content={},scrollTo=vi.fn(),measureLayout=vi.fn();
  const route={current:{getInnerViewRef:()=>content,scrollTo}};
  let tree:ReturnType<typeof create>;
  await act(async()=>{
    tree=create(React.createElement(RouteScroll.Provider,{value:route},
      React.createElement(AskLedger,{dark:false,context,onEvidence:vi.fn()})),{
      createNodeMock:()=>({measureLayout}),
    });
  });
  try{
    expect(tree.root.findAllByProps({children:'payment-7'})).toHaveLength(1);
    expect(measureLayout).toHaveBeenCalledExactlyOnceWith(content,expect.any(Function));
    const reveal=measureLayout.mock.calls[0][1];
    reveal(8,940);
    expect(scrollTo).toHaveBeenCalledWith({y:924,animated:false});
    await act(async()=>tree.update(null));
    reveal(8,1250);
    expect(scrollTo).toHaveBeenCalledOnce();
  }finally{act(()=>tree.unmount());}
});

it.each([
  ['a period',{},true],['a day',{day:'2026-03-08'},false],['a payment',{paymentId:'rail'},false],
])('offers the full analysis after Ask was opened for %s: %#',async(_name,point,offered)=>{
  const {tree}=await mount();
  try{
    const selection={...march,ownerId:'ux-user',ledgerId:'ux-ledger'};
    await act(async()=>tree.update(React.createElement(RouteRefreshFrame,{dark:false,header:()=>null,scrollRef:React.createRef()},
      React.createElement(AnalysisScreen,{dark:false,identity:{userId:'ux-user',ledgerId:'ux-ledger'},scope:{from:march.from,to:march.to},evidence:{selection,...point},scrollToTop(){}}))));
    const fold=tree.root.findAllByProps({accessibilityLabel:'Monthly analysis with AI'});
    expect(fold.length>0).toBe(offered);
    if(offered)await act(async()=>fold[0].props.onPress());
    expect(tree.root.findAllByProps({accessibilityLabel:'Run analysis'}).length>0).toBe(offered);
    expect(tree.root.findAllByProps({accessibilityLabel:question}).length).toBeGreaterThan(0);
  }finally{act(()=>tree.unmount());}
});

it('keeps only authorized draft fields through a held, changed or failed settings read',async()=>{
  const {tree,fields,control,type,press,refresh}=await mount();
  try{
    type(question,'Private visit');
    await press('Look up a shop');
    type(shop,'Page One');
    await press('Choose a region');
    await press('Canada');
    await press('Review search');
    expect(fields('Search once')).toHaveLength(1);
    let finish!:(body:string)=>void;
    ports.execute.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    await act(async()=>{void refresh();void refresh();});
    expect(fields(question)).toHaveLength(1);
    type(question,'Edited during refresh');
    await act(async()=>finish(settings('r2')));
    expect(control(question).value).toBe('Edited during refresh');
    expect(control(shop).value).toBe('Page One');
    expect(fields('Search once')).toHaveLength(0);
    expect(ports.execute).toHaveBeenCalledTimes(3);
    await press('Review search');
    expect(fields('Search once')).toHaveLength(1);
    ports.execute.mockRejectedValueOnce(Error('offline'));
    await act(async()=>refresh());
    expect(control(question).value).toBe('Edited during refresh');
    expect(control(shop).value).toBe('Page One');
    expect(fields('Search once')).toHaveLength(0);
    await act(async()=>tree.update(route('other')));
    expect(control(question).value).toBe('');
    await press('Look up a shop');
    expect(control(shop).value).toBe('');
  }finally{act(()=>tree.unmount());}
});

it('retires a late shop answer on provider change and avoids another preference read on unchanged refresh',async()=>{
  const {tree,fields,control,type,press,refresh}=await mount();
  try{
    const reads=()=>ports.executePulse.mock.calls.filter(([body])=>JSON.parse(body).operation==='read').length;
    expect(reads()).toBe(1);
    await act(async()=>refresh());
    expect(reads()).toBe(1);
    await press('Look up a shop');
    type(shop,'Page One');
    await press('Choose a region');
    await press('Canada');
    await press('Review search');
    const send=ports.executePulse.getMockImplementation()!;
    let release!:()=>void;
    ports.executePulse.mockImplementationOnce(async(body:string)=>{
      const result=await send(body);
      return new Promise(resolve=>{release=()=>resolve(result);});
    });
    await press('Search once');
    ports.execute.mockResolvedValueOnce(settings('r2'));
    await act(async()=>refresh());
    await act(async()=>release());
    // The before-preview consent read plus the refresh read (the held search's post-preview check is coalesced with the refresh read).
    expect(reads()).toBe(4);
    expect(control(shop).value).toBe('Page One');
    expect(fields('pageone.example.org')).toHaveLength(0);
    expect(fields('Search once')).toHaveLength(0);
  }finally{act(()=>tree.unmount());}
});

it('keeps the conversation of a chosen period when a person returns from a payment',async()=>{
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date('2026-03-09T16:00:00Z'));
  const identity={userId:march.ownerId,ledgerId:march.ledgerId},evidence={selection:march,periodKey:'month'},onEvidence=vi.fn();
  ports.readReportEvidence.mockImplementation(async({startDate:from,endDate:to}:{startDate:string;endDate:string})=>
    JSON.stringify({report:report({...march,from,to,revision:from},from===february.from?[purchase('cab',5000,{date:from})]:[])}));
  const {tree,fields,type,press}=await mount();
  const show=(isFocused:boolean)=>act(async()=>tree.update(React.createElement(RouteRefreshFrame,{dark:false,header:()=>null,scrollRef:React.createRef()},
    React.createElement(AnalysisScreen,{dark:false,isFocused,identity,evidence,onEvidence,scrollToTop(){}}))));
  const asked=()=>tree.root.findAll((node:{type:unknown;props:{accessibilityRole?:string;children?:unknown}})=>node.type==='Text'&&node.props.accessibilityRole==='header'&&node.props.children==='How much did I spend?');
  try{
    await show(true);
    await press('Mar 1–9, 2026');
    await press('Last month');
    type(question,'How much did I spend?');
    await press('Send question');
    await press('Check the payments');
    await act(async()=>tree.root.findAll((node:{type:unknown;props:{onPress?:unknown};findAllByProps(props:object):unknown[]})=>node.type==='Pressable'&&node.findAllByProps({children:'cab'}).length>0)[0].props.onPress());
    expect(onEvidence).toHaveBeenCalledWith(expect.objectContaining({paymentId:'cab'}));
    await show(false);
    expect(fields(question)).toHaveLength(0);
    await show(true);
    expect(asked()).toHaveLength(1);
  }finally{act(()=>tree.unmount());vi.useRealTimers();}
});

it('renders the answer of the AI alongside the local budget answer',async()=>{
  const selection={...march,ownerId:person.userId,ledgerId:person.ledgerId,filters:{category:'Travel',currency:null}};
  ports.readReportEvidence.mockResolvedValue(JSON.stringify({report:report(selection,[purchase('rail',35000)])}));
  ports.readModeView.mockResolvedValue(JSON.stringify({mode:'tracking',settings:{revision:5,currency:'CAD',preferredMode:'tracking'},
    summary:{month:'2026-03',categories:[{category:'Travel',direction:'expense',plannedMinor:50000,actualMinor:35000,varianceMinor:15000}]},
    activity:[{id:'rail',date:'2026-03-08',category:'Travel',activityMinor:-35000,kind:'expense'}]}));
  const server=askServer(person,{answer:()=>spoken('A short trip fits.',{next:['Why?'],sources:[{url:'https://example.org/a',title:'Hours'}]})});
  const {tree,control,type,press}=await mount({budget:true,server});
  try{
    type(question,'Can I afford another trip?');
    await press('Send question');
    expect(server.steps()).toEqual(['read','preview text','confirm']);
    const text=()=>tree.root.findAllByType('Text').flatMap((node:{children:unknown[]})=>node.children);
    expect(text()).toContain('A short trip fits.');
    // Follow-up chips and source links keep the 48 dp target.
    for(const label of ['Why?','Hours, example.org'])expect(control(label).style.minHeight).toBe(48);
    await press('Check the numbers');
    expect(text()).toContain('You have 150.00 CAD left in your plan.');
  }finally{act(()=>tree.unmount());}
});

it('empties the field and closes the keyboard the moment a question is sent, and gives it back after a failure',async()=>{
  ports.readReportEvidence.mockResolvedValue(JSON.stringify({report:report({...march,ownerId:person.userId,ledgerId:person.ledgerId},[purchase('rail',35000)])}));
  let fail!:(error:unknown)=>void;
  const server=askServer(person,{answer:()=>new Promise((_,reject)=>{fail=reject;})});
  const {tree,control,type,press}=await mount({server});
  try{
    type(question,'Is this normal for me?');
    dismiss.mockClear();
    await press('Send question');
    expect(control(question).value).toBe('');
    expect(tree.root.findAllByProps({children:'Is this normal for me?'}).length).toBeGreaterThan(0);
    expect(dismiss).toHaveBeenCalledOnce();
    await act(async()=>fail(Error('offline')));
    expect(control(question).value).toBe('Is this normal for me?');
    type(question,'How much did I spend?');
    await press('Send question');
    expect(control(question).value).toBe('');
    expect(server.asked).toHaveLength(1);
  }finally{act(()=>tree.unmount());}
});

it('pins one composer with one send button below the scrolling page',async()=>{
  const {tree,fields,type}=await mount();
  try{
    const page=tree.root.findByType('ScrollView');
    expect(page.findAllByType('TextInput')).toHaveLength(0);
    expect(page.findAllByProps({accessibilityLabel:'Send question'})).toHaveLength(0);
    expect(tree.root.findAllByType('TextInput')).toHaveLength(1);
    expect(tree.root.findAllByType('Pressable').filter((node:{props:{accessibilityLabel?:string}})=>node.props.accessibilityLabel==='Send question')).toHaveLength(1);
    expect(fields('Send question')[0].props.disabled).toBe(true);
    type(question,'Why is it higher?');
    expect(fields('Send question')[0].props.disabled).toBe(false);
  }finally{act(()=>tree.unmount());}
});

it('shows one card before the first question for the AI, and sends the question with the yes',async()=>{
  const {userId,ledgerId}=person,server=askServer(person,{allowed:false});
  ports.readReportEvidence.mockResolvedValue(JSON.stringify({report:report({...march,ownerId:userId,ledgerId},[purchase('rail',35000)])}));
  const {tree,fields,control,type,press}=await mount({server});
  const text=()=>tree.root.findAllByType('Text').flatMap((node:{children:unknown[]})=>node.children).join(' ');
  try{
    expect(text()).not.toMatch(/Preview fields|Nothing is sent|review every|may charge/);
    type(question,'Why is it higher?');
    await press('Send question');
    expect(text()).toMatch(/OpenAI answers.*payments.*4 requests.*charge.*Settings/);
    expect(control('Send question').disabled).toBe(true);
    await press('Not now');
    expect(control(question).value).toBe('Why is it higher?');
    expect(fields('Allow and ask')).toHaveLength(0);
    await press('Send question');
    server.fail('edit');
    await press('Allow and ask');
    expect(text()).toContain('could not be saved');
    expect(server.asked).toEqual([]);
    await press('Allow and ask');
    expect(text()).toContain('Rail rose.');
    type(question,'And now?');
    await press('Send question');
    expect([fields('Allow and ask').length,server.asked.length]).toEqual([0,2]);
    expect(text()).not.toMatch(/may charge/);
  }finally{act(()=>tree.unmount());}
});

it('lists payments newest first under a heading per period, and shows a puzzle its payments before the link',async()=>{
  const context={identity:{userId:march.ownerId,ledgerId:march.ledgerId},evidence:{selection:march,periodKey:'month' as const}};
  const current=[purchase('first',100,{date:march.from}),purchase('second',200),purchase('third',300,{date:march.to})];
  const before=[purchase('old',50,{date:february.from}),purchase('newer',60,{date:february.to})];
  ports.readReportEvidence.mockImplementation(async(query:{startDate:string})=>JSON.stringify({report:query.startDate===march.from?report(march,current):report(february,before)}));
  const open=AskThread.prototype.open;
  let thread!:AskThread;
  const spy=vi.spyOn(AskThread.prototype,'open').mockImplementation(function(this:AskThread){thread=this;return open.call(this);});
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(React.createElement(AskLedger,{dark:false,context}));});
  const texts=()=>tree.root.findAllByType('Text').map((node:{children:unknown[]})=>node.children.join(''));
  const listed=(wanted:string[])=>texts().filter((text:string)=>wanted.includes(text));
  try{
    await act(async()=>thread.ask('What changed?'));
    await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Check the payments'})[0].props.onPress());
    const order=['Mar 1–9, 2026','third','second','first','Feb 1–9, 2026','newer','old'];
    expect(listed(order).slice(-order.length)).toEqual(order);
    thread.discoveries={solve:()=>({kind:'sum',rows:current,key:'puzzle'})} as never;
    await act(async()=>{const done=thread.solve('Which two make the third?');thread.discoveries=undefined;await done;});
    const shown=['first','second','third','Compare categories'];
    expect(listed(shown).slice(-shown.length)).toEqual(shown);
  }finally{spy.mockRestore();act(()=>tree.unmount());}
});
