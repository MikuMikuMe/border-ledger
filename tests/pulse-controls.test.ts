import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
import {translatorFor} from '../shared/i18n';
import {readCalendarValue} from '../src/components/calendar';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{act,create}=require('react-test-renderer');
const keyboard=vi.hoisted(()=>({isVisible:vi.fn(()=>false),dismiss:vi.fn()}));
const nativeFocus=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  PixelRatio:{getFontScale:()=>2},Keyboard:keyboard,Text:'Text', View:'View', Pressable:'Pressable', TextInput:'TextInput', Modal:'Modal',
  ScrollView:'ScrollView', KeyboardAvoidingView:'KeyboardAvoidingView', StyleSheet:{create:(v:unknown)=>v},
  findNodeHandle:(node:any)=>node?.tag??null,Platform:{OS:'android'},NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},
}));
const {focusAccessibility}=await import('../mobile/src/features/finance/accessibilityFocus');
const {DetailModal}=await import('../mobile/src/components/ui/DetailModal');
const {ChartSelection}=await import('../mobile/src/components/ui/PulseControls');
const languages=await import('../mobile/src/i18n/mobile-language');
const {DateField,DatePicker}=await import('../mobile/src/components/ui/DatePicker');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;

describe('Pulse calendar',()=>{
  it.each(['2026-02-29','2026-13-01','0000-00-00','<script>'])('rejects impossible civil date %s',value=>{
    expect(readCalendarValue('date',value)).toBeUndefined();
  });
  it('preserves the leap day and rejects impossible months',()=>{
    expect(readCalendarValue('date','2024-02-29')).toBe('2024-02-29');
    expect(readCalendarValue('month','2024-13')).toBeUndefined();
  });
  it('returns focus via the native module, which decides by input mode',()=>{
    // Touch-mode return focuses via the native module (refused for touch,
    // accepted for keyboard). It must never use hasTVPreferredFocus:
    // ReactViewManager sets isFocusableInTouchMode=true + requestFocus(),
    // which leaves the ripple's focused rectangle stuck after a touch return
    // (see accessibilityFocus.ts). The native call also requests accessibility
    // focus, so TalkBack keeps its reading place.
    const setNativeProps=vi.fn();
    nativeFocus.mockClear();
    const ref={current:{tag:42,setNativeProps}} as unknown as Parameters<typeof focusAccessibility>[0];
    focusAccessibility(ref);
    expect(nativeFocus).toHaveBeenCalledWith(42);
    expect(setNativeProps).not.toHaveBeenCalled();
  });
  it('restores the year input after rotation without reopening on a height-only keyboard resize',()=>{
    const focus=vi.fn();
    vi.stubGlobal('requestAnimationFrame',(run:()=>void)=>{run();return 1;});
    vi.stubGlobal('cancelAnimationFrame',vi.fn());
    let tree:any;
    try {
      act(()=>{tree=create(React.createElement(DateField,{dark:false,label:'Date',value:'2026-11-01',onChange:vi.fn()}),
        {createNodeMock:()=>({focus})});});
      for(const name of ['Choose Date','Choose year']){
        act(()=>tree.root.findByProps({accessibilityLabel:name,accessibilityRole:'button'}).props.onPress());
      }
      const layout=(width:number,height:number)=>act(()=>tree.root.findByProps({accessibilityLabel:'Calendar year'}).parent.props.onLayout({nativeEvent:{layout:{width,height}}}));
      layout(360,600);
      focus.mockClear();
      layout(800,360);
      layout(800,200);
      expect(tree.root.findByProps({accessibilityLabel:'Calendar year'}).props.disableFullscreenUI).toBe(true);
      expect(focus).toHaveBeenCalledOnce();
    }finally{
      act(()=>tree.unmount());
      vi.unstubAllGlobals();
    }
  });
  it('keeps the sheet inside system bars, hides backdrop from keyboard and names narrow weekdays',()=>{
    let tree:any;
    act(()=>{tree=create(React.createElement(DateField,{dark:false,label:'Date',value:'2026-11-01',onChange:vi.fn()}));});
    act(()=>tree.root.findByProps({accessibilityLabel:'Choose Date',accessibilityRole:'button'}).props.onPress());
    expect(tree.root.findByType('SafeAreaView').props.edges).toContain('bottom');
    const buttons=tree.root.findAllByType('Pressable');
    expect(buttons.find((node:any)=>node.props.accessible===false)?.props.focusable).toBe(false);
    const title=tree.root.findAllByType('Text').find((node:any)=>node.props.children==='Choose Date');
    expect(title.props.importantForAccessibility).toBe('yes');
    expect(title.props.accessible).not.toBe(true);
    const close=buttons.find((node:any)=>node.props.accessibilityLabel==='Close Choose Date');
    act(()=>close.props.onFocus());
    expect(close.props.style.some((style:any)=>style?.borderColor&&style.borderColor!=='transparent')).toBe(true);
    const days=tree.root.findAllByType('Text').filter((node:any)=>node.props.accessibilityRole==='header'&&node.props.accessibilityLabel);
    expect(days.map((node:any)=>node.props.children)).toEqual(['S','M','T','W','T','F','S']);
    expect(days.map((node:any)=>node.props.accessibilityLabel)).toEqual(['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']);
    act(()=>tree.unmount());
  });
  it.each([
    ['zh-Hans','日','星期日'],['zh-Hant','日','星期日'],['ja','日','日曜日'],
    ['fr','D','dimanche'],['es','D','domingo'],
  ] as const)('retains spoken weekday names with compact %s labels',(language,glyph,label)=>{
    const locale=vi.spyOn(languages,'useMobileLanguage').mockReturnValue({
      language,t:translatorFor('mobile',language),status:'idle',
    });
    let tree:any;
    try{
      act(()=>{tree=create(React.createElement(DatePicker,{dark:false,title:'Date',value:'2026-11-01',onChoose:vi.fn(),onClose:vi.fn()}));});
      const headings=tree.root.findAllByType('Text').filter((node:any)=>node.props.accessibilityRole==='header'&&node.props.accessibilityLabel);
      expect(headings).toHaveLength(7);
      expect(headings[0].props).toMatchObject({children:glyph,accessibilityLabel:label});
    }finally{
      act(()=>tree.unmount());
      locale.mockRestore();
    }
  });
  it('backs out of year and date in one native sheet without changing the draft',()=>{
    let tree:any;
    const change=vi.fn(),close=vi.fn();
    act(()=>{tree=create(React.createElement(DetailModal,{dark:false,title:'Edit',onClose:close},
      React.createElement(DateField,{dark:false,label:'Date',value:'2026-11-01',onChange:change})));});
    const press=(name:string)=>act(()=>tree.root.findByProps({accessibilityLabel:name,accessibilityRole:'button'}).props.onPress());
    const back=()=>act(()=>tree.root.findByType('Modal').props.onRequestClose());
    press('Choose Date');
    expect(tree.root.findAllByType('Modal')).toHaveLength(1);
    const calendarBack=tree.root.findByType('Modal').props.onRequestClose;
    press('Choose year');
    keyboard.isVisible.mockReturnValueOnce(true);
    back();
    expect(keyboard.dismiss).toHaveBeenCalledOnce();
    expect(tree.root.findByProps({accessibilityLabel:'Calendar year'}).props.value).toBe('2026');
    act(()=>calendarBack());
    expect(tree.root.findAllByProps({accessibilityLabel:'Calendar year'})).toHaveLength(0);
    expect(tree.root.findByProps({accessibilityLabel:'Choose year',accessibilityRole:'button'})).toBeTruthy();
    back();
    expect(change).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(tree.root.findByType('TextInput').props.value).toBe('2026-11-01');
    back();
    expect(close).toHaveBeenCalledOnce();
    act(()=>tree.unmount());
  });
});

describe('Native chart selection',()=>{
  it('leaves vertical scrolling alone, cancels interrupted scrubs and commits one switch action',()=>{
    let tree:any;
    const onSelect=vi.fn();
    act(()=>{tree=create(React.createElement(ChartSelection,{dark:false,label:'Spending',index:1,points:['a','b','c'],onSelect}));});
    const selector=()=>tree.root.findByProps({accessibilityRole:'adjustable'}).props;
    const touch=(x:number,y=0)=>({nativeEvent:{pageX:x,pageY:y,locationX:x}});
    selector().onLayout({nativeEvent:{layout:{width:300}}});
    selector().onTouchStart(touch(0));
    expect(selector().onMoveShouldSetResponder(touch(10,20))).toBe(false);
    expect(selector().onMoveShouldSetResponder(touch(75))).toBe(true);
    act(()=>selector().onResponderGrant(touch(0)));
    act(()=>selector().onResponderMove(touch(300)));
    expect(selector().accessibilityValue.text).toBe('b');
    expect(tree.root.findByType('Text').props.children).toBe('c');
    act(()=>selector().onResponderTerminate());
    expect(tree.root.findByType('Text').props.children).toBe('b');
    expect(onSelect).not.toHaveBeenCalled();
    act(()=>selector().onAccessibilityAction({nativeEvent:{actionName:'increment'}}));
    expect(onSelect.mock.calls).toEqual([[2]]);
    act(()=>tree.unmount());
  });
});
