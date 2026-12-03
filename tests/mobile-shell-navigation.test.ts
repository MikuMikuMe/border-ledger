import {createRequire} from 'node:module';
import {afterEach, describe, expect, it, vi} from 'vitest';
const require = createRequire(new URL('../mobile/package.json', import.meta.url));
const React = require('react');
const {act, create} = require('react-test-renderer');
const device = vi.hoisted(() => ({back: undefined as undefined | (() => boolean), focus:vi.fn(), fontScale: 1}));
vi.mock('../mobile/node_modules/react-native/index.js', () => ({
  Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', Platform:{OS:'android'},NativeModules:{NativeAccessibilityFocus:{focus:device.focus}},AccessibilityInfo:{setAccessibilityFocus:vi.fn()},findNodeHandle:(node:any)=>node?.tag??null,
  StyleSheet: {create: (value: unknown) => value, hairlineWidth: 1},
  useWindowDimensions: () => ({width: 411, fontScale: device.fontScale}),
  BackHandler: {addEventListener: (_: string, handler: () => boolean) => {device.back = handler; return {remove() {device.back = undefined;}};}},
}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js', () => ({SafeAreaView: 'SafeAreaView'}));
const {ShellNavigation} = await import('../mobile/src/screens/ShellNavigation');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
let tree: any;
afterEach(() => {if (tree) act(() => tree.unmount());vi.useRealTimers();device.focus.mockClear();device.fontScale=1;});
const label = (node: any): string => node.findAllByType('Text').map((text: any) => text.children.join('')).join(' ');
const press = (name: string) => act(() => tree.root.findAllByType('Pressable').find((node: any) => label(node).startsWith(name)).props.onPress());
const addLabel = 'Add transaction';
function mount(initialDestination = 'overview', onSignOut = async () => {}, onAbout = () => {}) {
  act(() => {tree = create(React.createElement(ShellNavigation, {dark: false, initialDestination, onAbout, onSignOut, renderPage: (page: string, _open: unknown, addRequest: unknown) => React.createElement('Page', {page, addRequest})}),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel===addLabel?88:1,scrollTo:()=>{}})});});
}
const current = () => tree.root.findByType('Page').props.page;
describe('Android shell navigation', () => {
  it('offers exactly two ordered entry choices in Activity and none in Overview', () => {
    mount('activity');
    press(addLabel);
    expect(tree.root.findAllByType('Pressable').map(label).filter((name: string) => ['Enter manually', 'Scan receipt'].includes(name))).toEqual(['Enter manually', 'Scan receipt']);
    expect(tree.root.findByProps({accessibilityLabel: addLabel}).props.accessibilityState.expanded).toBe(true);
    act(() => {device.back?.();});
    press('Overview');
    expect(tree.root.findAllByProps({accessibilityLabel: addLabel})).toHaveLength(0);
  });
  it('anchors the Add control alongside the Activity heading above the scrolling records', () => {
    mount('activity');
    const heading = tree.root.findAllByType('Text').find((node: any) => node.props.accessibilityRole === 'header' && node.children.join('') === 'Activity');
    const toolbar = heading.parent;
    const add = toolbar.findByProps({accessibilityLabel: addLabel});
    expect(label(add)).toBe(addLabel);
    const touchTarget = add.props.style({pressed: false})[0];
    expect(touchTarget.minWidth).toBeGreaterThanOrEqual(48);
    expect(touchTarget.minHeight).toBeGreaterThanOrEqual(48);
    expect(tree.root.findByType('ScrollView').findAllByProps({accessibilityLabel: addLabel})).toHaveLength(0);
  });
  it('gives the Activity heading its own line at 200% system text', () => {
    device.fontScale = 2;
    mount('activity');
    const heading = tree.root.findByProps({accessibilityRole: 'header'});
    expect(heading.props.style).toContainEqual({width: '100%'});
  });
  it('shows immediate pressed feedback on both quick-add controls', () => {
    mount('activity');
    const add = tree.root.findByProps({accessibilityLabel: addLabel});
    expect(add.props.style({pressed: true})).not.toEqual(add.props.style({pressed: false}));
    press(addLabel);
    const manual = tree.root.findByProps({accessibilityLabel: 'Enter manually'});
    expect(manual.props.style({pressed: true})).not.toEqual(manual.props.style({pressed: false}));
  });
  it('opens the Activity add menu and dismisses it with Back', () => {
    mount('activity');
    press(addLabel);
    expect(tree.root.findAllByType('Pressable').some((node: any) => label(node) === 'Enter manually')).toBe(true);
    act(() => {device.back?.();});
    expect(current()).toBe('activity');
    expect(tree.root.findAllByType('Pressable').some((node: any) => label(node) === 'Enter manually')).toBe(false);
  });
  it('returns screen-reader focus to Add after dismissing the menu', () => {
    vi.useFakeTimers();mount('activity');press(addLabel);act(()=>{device.back?.();});
    act(()=>vi.runAllTimers());expect(device.focus).toHaveBeenCalledWith(88);
  });
  it('does not return focus to Add while opening manual entry', () => {
    vi.useFakeTimers();mount('activity');press(addLabel);press('Enter manually');
    act(()=>vi.runAllTimers());expect(device.focus).not.toHaveBeenCalled();
  });
  it('returns focus to Add when the manual transaction dialog closes', () => {
    vi.useFakeTimers();
    function Page({addRequest}: {addRequest:{onClose():void}|null}) {return addRequest?React.createElement('Pressable',{accessibilityLabel:'Close synthetic form',onPress:addRequest.onClose}):null;}
    act(()=>{tree=create(React.createElement(ShellNavigation,{dark:false,initialDestination:'activity',onAbout(){},onSignOut:async()=>{},renderPage:(_page:string,_open:unknown,addRequest: unknown)=>React.createElement(Page,{addRequest})}),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel===addLabel?88:1,scrollTo:()=>{}})});});
    press(addLabel);press('Enter manually');act(()=>tree.root.findByProps({accessibilityLabel:'Close synthetic form'}).props.onPress());
    act(()=>vi.runAllTimers());expect(device.focus).toHaveBeenCalledWith(88);
  });
  it('dismisses outside the add menu and sends a manual request when selected', () => {
    mount('activity'); press(addLabel);
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss add menu'}).props.onPress());
    expect(tree.root.findAllByType('Pressable').some((node: any) => label(node) === 'Enter manually')).toBe(false);
    press(addLabel); press('Enter manually');
    expect(tree.root.findByType('Page').props.addRequest.mode).toBe('manual');
  });
  it('forwards Scan receipt to Activity and keeps the list mounted', () => {
    mount('activity');
    const before = tree.root.findByType('ScrollView');
    press(addLabel);
    press('Scan receipt');
    expect(tree.root.findByType('Page').props.addRequest.mode).toBe('scan');
    expect(tree.root.findByType('ScrollView')).toBe(before);
    act(() => tree.root.findByType('Page').props.addRequest.onClose());
    expect(tree.root.findByType('Page').props.addRequest).toBeNull();
  });
  it('keeps four primary destinations outside the scrolling content and exposes every secondary page', () => {
    mount();
    const tabs = tree.root.findAllByType('Pressable').filter((node: any) => node.props.accessibilityRole === 'tab');
    expect(tabs.map(label)).toEqual(['Overview', 'Activity', 'Review', 'More']);
    expect(tree.root.findByType('ScrollView').findAll((node: any) => node.props.accessibilityRole === 'tab')).toHaveLength(0);
    for (const [name, page] of [['Accounts', 'accounts'], ['Recurring', 'recurring'], ['Wealth', 'wealth'], ['Import and export', 'files']]) {
      press('More'); press(name); expect(current()).toBe(page);
      expect(tree.root.findAllByType('Pressable').find((node: any) => label(node) === 'More').props.accessibilityState.selected).toBe(true);
    }
    press('More'); press('Settings'); expect(current()).toBe('settings');
    press('Categories'); expect(current()).toBe('categories');
    act(() => {device.back?.();}); expect(current()).toBe('settings');
    press('Connected devices'); expect(current()).toBe('devices');
    act(() => {device.back?.();}); expect(current()).toBe('settings');
    press('Notification capture'); expect(current()).toBe('capture');
    press('Back'); expect(current()).toBe('settings');
    press('Activity'); expect(current()).toBe('activity');
    act(() => {device.back?.();}); expect(current()).toBe('overview');
    expect(device.back?.()).toBe(false);
  });
  it('retains notification deep links and supplies a return path', () => {
    mount('capture'); expect(current()).toBe('capture');
    press('Back'); expect(tree.root.findAllByType('Page')).toHaveLength(0);
    press('Overview'); expect(current()).toBe('overview');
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
