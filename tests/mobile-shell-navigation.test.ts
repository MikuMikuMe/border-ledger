import {createRequire} from 'node:module';
import {afterEach, describe, expect, it, vi} from 'vitest';
const require = createRequire(new URL('../mobile/package.json', import.meta.url));
const React = require('react');
const {act, create} = require('react-test-renderer');
const device = vi.hoisted(() => ({back: undefined as undefined | (() => boolean), focus:vi.fn(), alert:vi.fn(), width: 411, fontScale: 1}));
vi.mock('../mobile/node_modules/react-native/index.js', () => ({
  Image: 'Image', Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView', RefreshControl: 'RefreshControl', Alert:{alert:device.alert}, Platform:{OS:'android'},NativeModules:{NativeAccessibilityFocus:{focus:device.focus}},AccessibilityInfo:{setAccessibilityFocus:vi.fn()},findNodeHandle:(node:any)=>node?.tag??null,
  StyleSheet: {create: (value: unknown) => value, hairlineWidth: 1},
  useWindowDimensions: () => ({width: device.width, fontScale: device.fontScale}),
  BackHandler: {addEventListener: (_: string, handler: () => boolean) => {device.back = handler; return {remove() {device.back = undefined;}};}},
}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js', () => ({SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js',()=>({Canvas:'Canvas',Path:'Path'}));
const {useRouteRefresh} = await import('../mobile/src/components/ui/RouteRefresh');
const {ShellNavigation} = await import('../mobile/src/screens/ShellNavigation');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
let tree: any;
afterEach(() => {if (tree) act(() => tree.unmount());vi.useRealTimers();device.focus.mockClear();device.width=411;device.fontScale=1;});
const label = (node: any): string => node.findAllByType('Text').map((text: any) => text.children.join('')).join(' ');
const press = (name: string) => act(() => tree.root.findAllByType('Pressable').find((node: any) => node.props.accessibilityLabel === name || label(node).startsWith(name)).props.onPress());
const addLabel = 'Add transaction';
function mount(initialDestination = 'overview', onSignOut = async () => {}, onAbout = () => {}) {
  act(() => {tree = create(React.createElement(ShellNavigation, {dark: false, initialDestination, onAbout, onSignOut, renderPage: (page: string, open: unknown, addRequest: unknown, _: unknown, scope: unknown, visible: boolean) => React.createElement('Page', {page, open, addRequest, scope, visible})}),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel===addLabel?88:1,scrollTo:()=>{}})});});
}
const activePage = () => tree.root.findAllByType('Page').find((node: any) => node.props.visible);
const current = () => activePage().props.page;
describe('Android shell navigation', () => {
  it('excludes the hidden Spending surface from keyboard and accessibility navigation', () => {
    mount();
    const report = activePage();
    for (const tab of ['Activity', 'Review', 'More']) {
      press(tab);
      const hidden=tree.root.findAllByProps({importantForAccessibility:'no-hide-descendants'})
        .find((node:any)=>node.findAllByType('Page').includes(report));
      expect(hidden.props.style).toMatchObject({display:'none'});
      expect(report.props.visible).toBe(false);
    }
    press('Pulse');
    expect(activePage()).toBe(report);
    expect(report.props.visible).toBe(true);
  });
  it('never moves or collapses a kept tab, so Android does not rebuild its chart surface', () => {
    mount();
    press('Activity');
    const slots = () => tree.root.findAllByProps({collapsable: false}).map((node: any) => node.findByType('Page').props.page);
    for (const [tab, expected] of [['Review', ['activity', 'overview', 'review']], ['Activity', ['activity', 'overview']], ['Pulse', ['activity', 'overview']]] as const) {
      press(tab);
      expect(slots()).toEqual(expected);
    }
  });
  it('gives a page title its natural height, so the tail of a letter is not cut', () => {
    mount();
    press('More');press('Budget');
    const title = tree.root.findAllByType('Text').find((node: any) => node.props.accessibilityRole === 'header' && node.props.children === 'Budget');
    const style = Object.assign({}, ...[title.props.style].flat(3).filter(Boolean));
    expect(style.fontSize).toBe(22);
    expect(style.lineHeight).toBeUndefined();
  });
  it('keeps already hidden finance tabs idle across unrelated primary navigation', () => {
    const renderPage=vi.fn((page:string,_open:unknown,_request:unknown,_scroll:unknown,_scope:unknown,visible:boolean)=>
      React.createElement('Page',{page,visible}));
    act(()=>{tree=create(React.createElement(ShellNavigation,{dark:false,initialDestination:'overview',onAbout(){},onSignOut:async()=>{},renderPage}));});
    press('Activity');
    press('Review');
    renderPage.mockClear();
    press('More');
    expect(renderPage.mock.calls.map(([page])=>page)).toEqual([]);
    press('Pulse');
    expect(current()).toBe('overview');
    expect(renderPage.mock.calls.map(([page])=>page)).toEqual(['overview']);
  });
  it.each(['overview', 'activity'])('starts manual entry immediately on %s and restores the initiating button', (origin) => {
    vi.useFakeTimers();
    mount(origin);
    const page = tree.root.findByType('Page');
    press(addLabel);
    expect(page.props.addRequest.mode).toBe('manual');
    expect(current()).toBe(origin);
    expect(device.focus).not.toHaveBeenCalled();
    act(() => {device.back?.();});
    expect(tree.root.findByType('Page')).toBe(page);
    expect(page.props.addRequest).toBeNull();
    act(() => vi.runAllTimers());
    expect(device.focus).toHaveBeenCalledWith(88);
  });
  it.each(['overview', 'activity'])('puts Add transaction in the wrapping %s header and gives four destinations equal space', (origin) => {
    mount(origin);
    const button = tree.root.findByProps({accessibilityLabel: addLabel});
    const target = button.props.style({pressed: false})[0];
    expect(target.minWidth).toBeGreaterThanOrEqual(48);
    expect(target.minHeight).toBeGreaterThanOrEqual(48);
    expect(button.props.style({pressed: true})).not.toEqual(button.props.style({pressed: false}));
    expect(label(button)).toBe('');
    expect(button.findAllByProps({accessible: false})).toHaveLength(1);
    const header = tree.root.findByProps({accessibilityRole: 'header'}).parent;
    expect(header.findByProps({accessibilityLabel: addLabel})).toBe(button);
    expect(header.props.style[0].flexWrap).toBe('wrap');
    const chrome = tree.root.findByProps({accessibilityRole: 'tablist'});
    const tabs = chrome.findAllByType('Pressable');
    expect(tabs.map((tab: any) => tab.props.accessibilityRole)).toEqual(Array(4).fill('tab'));
    expect(tabs.map((tab: any) => tab.props.style({pressed: false})[0].flex)).toEqual(Array(4).fill(1));
    expect(tree.root.findAllByType('ScrollView')).toHaveLength(0);
  });
  it('lets the heading wrap the action and gives the four tabs two wide columns at 360dp with 200% text', () => {
    device.width = 360;
    device.fontScale = 2;
    mount();
    const heading = tree.root.findByProps({accessibilityRole: 'header'});
    expect(heading.props.style[0]).toMatchObject({flexShrink: 0, maxWidth: '100%'});
    expect(heading.parent.props.style[0].flexWrap).toBe('wrap');
    const chrome = tree.root.findByProps({accessibilityRole: 'tablist'});
    expect(chrome.props.style[0].flexWrap).toBe('wrap');
    const tabs = chrome.findAllByType('Pressable');
    expect(tabs.map((tab: any) => tab.props.style({pressed: false})[1].flexBasis)).toEqual(Array(4).fill('50%'));
    expect(tabs.map(label)).toEqual(['Pulse', 'Activity', 'Review', 'More']);
    for (const tab of tabs) {
      const style = Object.assign({}, ...tab.props.style({pressed: false}));
      expect(style).toMatchObject({flexDirection: 'row', flexWrap: 'wrap'});
      expect(style.minHeight).toBeGreaterThanOrEqual(48);
      expect(tab.findByType('Text').props.numberOfLines).toBeUndefined();
    }
    press(addLabel);
    expect(tree.root.findByType('Page').props.addRequest.mode).toBe('manual');
  });
  it('retains report and analysis while opening scoped evidence and restores them on Back', () => {
    mount();
    const report = tree.root.findByType('Page');
    const period = {from: '2026-01-01', to: '2026-01-31', widerScope: true};
    act(() => report.props.open('analysis', {period}));
    const analysis = tree.root.findAllByType('Page').find((node: any) => node.props.page === 'analysis');
    expect(analysis.props.scope.period).toEqual(period);
    expect(report.props.visible).toBe(false);
    const category = {from: period.from, to: period.to, category: 'Groceries'};
    act(() => analysis.props.open('activity', {category}));
    expect(tree.root.findAllByType('Page').at(-1).props.scope.category).toEqual(category);
    act(() => {device.back?.();});
    expect(tree.root.findAllByType('Page').find((node: any) => node.props.page === 'analysis')).toBe(analysis);
    act(() => {device.back?.();});
    expect(tree.root.findByType('Page')).toBe(report);
    expect(report.props.visible).toBe(true);
    press('Activity');
    expect(activePage().props.scope.category).toBeUndefined();
  });
  // A hidden page keeps its header, but touch and screen readers must not reach it.
  const reachable = () => tree.root.findAllByProps({accessibilityLabel:addLabel}).filter((node: any) => {
    for (let at = node.parent; at; at = at.parent) if (at.props.importantForAccessibility === 'no-hide-descendants') return at.props.style.display !== 'none';
    return true;
  });
  it('shows a page before it updates the one it replaces', () => {
    const seen: string[] = [];
    act(() => {tree = create(React.createElement(ShellNavigation, {dark:false, initialDestination:'overview', onAbout(){}, onSignOut:async () => {},
      renderPage: (...[page, , , , , visible]: any[]) => {seen.push(page + (visible ? ' shown' : ' hidden')); return null;}}));});
    press('Activity');
    seen.length = 0;
    press('Review');
    expect(seen).toEqual(['review shown', 'activity hidden']);
  });
  it('keeps primary routes mounted across tab changes and excludes hidden header actions', () => {
    mount();
    const home = activePage();
    expect(label(tree.root.findByProps({accessibilityRole:'header'}).parent)).toContain('Border Ledger');
    press('Activity');
    const activity = activePage();
    expect(reachable()).toHaveLength(1);
    press('More');
    expect(reachable()).toHaveLength(0);
    press('Ask your ledger');
    expect(current()).toBe('analysis');
    press('Activity');
    expect(activePage()).toBe(activity);
    act(() => {device.back?.();});
    expect(activePage()).toBe(home);
  });
  it('keeps Android’s native refresh wrapper mounted while a route enables or disables its read', () => {
    let enable!: (next: boolean) => void;
    function ConditionalRead() {
      const [ready,setReady] = React.useState(false);
      enable = setReady;
      useRouteRefresh(ready ? () => {} : undefined);
      return React.createElement('ConditionalRead');
    }
    act(() => {tree = create(React.createElement(ShellNavigation, {dark:false, initialDestination:'accounts', onAbout(){}, onSignOut:async () => {}, renderPage: () => React.createElement(ConditionalRead)}));});
    const wrapper = () => tree.root.findByType('ScrollView').props.refreshControl;
    const before = tree.root.findByType('ConditionalRead');
    expect(wrapper().props.enabled).toBe(false);
    act(() => enable(true));
    expect(wrapper().type).toBe('RefreshControl');
    expect(wrapper().props.enabled).toBe(true);
    act(() => enable(false));
    expect(wrapper().props.enabled).toBe(false);
    expect(tree.root.findByType('ConditionalRead')).toBe(before);
  });
  for (const [initialDestination, title, width, fontScale, place] of [
    ['capture', 'Notification capture', 360, 2, 'below'],
    ['devices', 'Connected devices', 320, 1, 'beside'],
    ['files', 'Import and export', 411, 1, 'beside'],
    ['accounts', 'Accounts', 360, 2, 'below'],
  ] as const) it(`gives ${initialDestination} an uncut title with Back and refresh at ${title}, ${width}dp × ${fontScale}, ${place} Back`, () => {
    device.width = width;
    device.fontScale = fontScale;
    function Readable() {
      useRouteRefresh(() => {});
      return null;
    }
    act(() => {tree = create(React.createElement(ShellNavigation, {dark: true, initialDestination, onAbout(){},
      onSignOut: async () => {}, renderPage: () => React.createElement(Readable)}));});
    const heading = tree.root.findByProps({accessibilityRole:'header'});
    expect(heading.children).toEqual([title]);
    const titleStyle = Object.assign({}, ...[heading.props.style].flat().filter(Boolean));
    const below = place === 'below';
    expect(titleStyle).toMatchObject(below ? {width:'100%', flexShrink:0, fontSize:28, fontFamily:'Manrope-720'}
      : {flexGrow:1, flexShrink:1, flexBasis:0, fontSize:22, fontFamily:'Manrope-700'});
    expect(titleStyle.lineHeight).toBeUndefined();
    // A title beside Back wraps instead of ending in dots.
    expect(heading.props.numberOfLines).toBeUndefined();
    const header = heading.parent;
    expect(Object.assign({}, ...header.props.style.filter(Boolean)).flexWrap).toBe(below ? 'wrap' : 'nowrap');
    expect(header.findAllByType('Pressable').map((item:any) => item.props.accessibilityLabel)).toEqual(['Back to More', 'More options']);
    if (below) expect(header.findAllByType('Text').at(-1)).toBe(heading);
    press('More options');
    expect(device.alert.mock.lastCall![2].map((item:any) => item.text)).toContain('Refresh');
    press('Back to More');
    expect(tree.root.findAllByType('Readable')).toHaveLength(0);
  });
  it('pull and overflow share one pending read without remounting or changing routes', async () => {
    let finish!: () => void;
    const read = vi.fn(() => new Promise<void>(resolve => {finish = resolve;}));
    function Readable() {
      useRouteRefresh(read);
      return React.createElement('Readable');
    }
    act(() => {tree = create(React.createElement(ShellNavigation, {dark:false, initialDestination:'accounts', onAbout(){}, onSignOut:async () => {}, renderPage: () => React.createElement(Readable)}));});
    const heading = tree.root.findByProps({accessibilityRole:'header'});
    const header = heading.parent;
    expect(Object.assign({},...header.props.style).flexWrap).toBe('nowrap');
    expect(Object.assign({},...heading.props.style)).toMatchObject({flexGrow:1,flexShrink:1,flexBasis:0});
    expect(header.findByProps({accessibilityLabel:'Back to More'})).toBeTruthy();
    expect(header.findByProps({accessibilityLabel:'More options'})).toBeTruthy();
    const before = tree.root.findByType('Readable');
    const pull = () => tree.root.findByType('ScrollView').props.refreshControl.props;
    await act(async () => {void pull().onRefresh();});
    expect(pull().refreshing).toBe(true);
    press('More options');
    const menu = device.alert.mock.lastCall![2];
    await act(async () => {void menu.find((item:any) => item.text === 'Refresh').onPress();});
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => {finish();});
    expect(pull().refreshing).toBe(false);
    expect(tree.root.findByType('Readable')).toBe(before);
    await act(async () => {void menu.find((item:any) => item.text === 'Refresh').onPress();});
    expect(read).toHaveBeenCalledTimes(2);
    await act(async () => {finish();});
  });
  it('keeps four primary destinations outside the scrolling content and exposes every secondary page', () => {
    mount();
    const tabs = tree.root.findAllByType('Pressable').filter((node: any) => node.props.accessibilityRole === 'tab');
    expect(tabs.map(label)).toEqual(['Pulse', 'Activity', 'Review', 'More']);
    expect(tree.root.findAllByType('ScrollView')).toHaveLength(0);
    for (const [name, page] of [['Categories', 'categories'], ['Accounts', 'accounts'], ['Recurring', 'recurring'], ['Wealth', 'wealth'], ['Import and export', 'files']]) {
      press('More'); press(name); expect(current()).toBe(page);
      expect(tree.root.findAllByType('Pressable').find((node: any) => label(node) === 'More').props.accessibilityState.selected).toBe(true);
    }
    press('More'); press('Settings'); expect(current()).toBe('settings');
    press('Categories'); expect(current()).toBe('categories');
    act(() => {device.back?.();}); expect(current()).toBe('settings');
    press('Connected devices'); expect(current()).toBe('devices');
    act(() => {device.back?.();}); expect(current()).toBe('settings');
    press('Notification capture'); expect(current()).toBe('capture');
    press('Back to Settings'); expect(current()).toBe('settings');
    press('Activity'); expect(current()).toBe('activity');
    act(() => {device.back?.();}); expect(current()).toBe('overview');
    expect(device.back?.()).toBe(false);
  });
  it('retains notification deep links and supplies a return path', () => {
    mount('capture'); expect(current()).toBe('capture');
    press('Back to More'); expect(tree.root.findAllByType('Page')).toHaveLength(0);
    press('Pulse'); expect(current()).toBe('overview');
  });
  it.each(['Notification capture','Connected devices','Categories'])('returns to the original Settings scroll owner and %s control', name => {
    mount('settings');
    const settings = activePage();
    const frame = tree.root.findByType('ScrollView');
    press(name);
    expect(current()).not.toBe('settings');
    expect(device.focus).not.toHaveBeenCalled();
    act(() => {device.back?.();});
    expect(activePage()).toBe(settings);
    expect(tree.root.findByType('ScrollView')).toBe(frame);
    expect(device.focus).toHaveBeenCalledTimes(1);
    expect(device.focus).toHaveBeenCalledWith(1);
  });
  it('does not publish a failed read after its registration is retired',async () => {
    let reject!: () => void, disable!: () => void;
    function Readable() {
      const [enabled,setEnabled]=React.useState(true);
      disable=()=>setEnabled(false);
      useRouteRefresh(enabled ? ()=>new Promise<void>((_,fail)=>{reject=()=>fail(new Error('offline'));}) : undefined);
      return null;
    }
    act(() => {tree=create(React.createElement(ShellNavigation,{dark:false,initialDestination:'settings',onAbout(){},onSignOut:async()=>{},renderPage:()=>React.createElement(Readable)}));});
    await act(async()=>{void tree.root.findByType('ScrollView').props.refreshControl.props.onRefresh();});
    act(disable);
    await act(async()=>reject());
    expect(tree.root.findAllByProps({accessibilityRole:'alert'})).toHaveLength(0);
  });
  it('opens the same About route from More and Settings', () => {
    const openAbout = vi.fn();
    mount('overview', undefined, openAbout);
    press('More'); press('About Border Ledger');
    expect(openAbout).toHaveBeenCalledTimes(1);
    press('Settings');
    expect(tree.root.findAllByType('Pressable').map(label)).toContain('About Border Ledger');
    press('About Border Ledger');
    expect(openAbout).toHaveBeenCalledTimes(2);
  });
  it('keeps sign out in More and shows a retryable failure', async () => {
    mount('overview', async () => {throw new Error('offline');});
    expect(tree.root.findAllByType('Pressable').some((node: any) => label(node) === 'Sign out')).toBe(false);
    press('More');
    await act(async () => {press('Sign out');});
    expect(tree.root.findAllByType('Text').some((node: any) => node.children.join('').includes('Please try again'))).toBe(true);
  });
});
