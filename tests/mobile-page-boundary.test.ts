import {createRequire} from 'node:module';
import {afterEach, describe, expect, it, vi} from 'vitest';
const require = createRequire(new URL('../mobile/package.json', import.meta.url));
const React = require('react');
const {act, create} = require('react-test-renderer');
const device = vi.hoisted(() => ({back: undefined as undefined | (() => boolean)}));
vi.mock('../mobile/node_modules/react-native/index.js', () => ({
  Image: 'Image', Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView', RefreshControl: 'RefreshControl',
  Alert: {alert: vi.fn()}, Platform: {OS: 'android'}, NativeModules: {NativeAccessibilityFocus: {focus: vi.fn()}},
  AccessibilityInfo: {setAccessibilityFocus: vi.fn()}, findNodeHandle: (node: any) => node?.tag ?? null,
  StyleSheet: {create: (value: unknown) => value, hairlineWidth: 1},
  useWindowDimensions: () => ({width: 411, fontScale: 1}),
  BackHandler: {addEventListener: (_: string, handler: () => boolean) => {device.back = handler; return {remove() {device.back = undefined;}};}},
}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js', () => ({SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js', () => ({Canvas: 'Canvas', Path: 'Path'}));
const {ShellNavigation} = await import('../mobile/src/screens/ShellNavigation');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const state = {fail: true};
function Page({page}: {page: string}) {
  if (page === 'wealth' && state.fail) throw new Error('cannot draw');
  return React.createElement('PageBody', {page});
}
let tree: any;
afterEach(() => {if (tree) act(() => tree.unmount()); tree = undefined; state.fail = true; vi.restoreAllMocks();});
const label = (node: any): string => node.findAllByType('Text').map((text: any) => text.children.join('')).join(' ');
const press = (name: string) => act(() => tree.root.findAllByType('Pressable').find((node: any) => node.props.accessibilityLabel === name || label(node).startsWith(name)).props.onPress());
const page = () => tree.root.findAllByType('PageBody').find((node: any) => node.props.page === 'wealth');
function mount() {
  act(() => {tree = create(React.createElement(ShellNavigation, {dark: false, initialDestination: 'overview', onAbout() {}, onSignOut: async () => {},
    renderPage: (name: string) => React.createElement(Page, {page: name})}), {createNodeMock: (element: any) => ({tag: 1, scrollTo: () => {}})});});
}
describe('Android page error boundary', () => {
  it('keeps the bottom bar and redraws the page on Try again or after a return', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    mount();
    press('More');
    press('Wealth');
    expect(label(tree.root)).toContain('This page could not be shown.');
    expect(label(tree.root)).not.toContain('cannot draw');
    expect(tree.root.findByProps({accessibilityRole: 'tablist'})).toBeTruthy();
    expect(tree.root.findAllByType('PageBody').some((node: any) => node.props.page === 'wealth')).toBe(false);

    state.fail = false;
    press('Try again');
    expect(page()).toBeTruthy();
    expect(label(tree.root)).not.toContain('This page could not be shown.');

    press('Pulse');
    state.fail = true;
    press('More');
    press('Wealth');
    expect(label(tree.root)).toContain('This page could not be shown.');
    state.fail = false;
    press('Pulse');
    press('More');
    press('Wealth');
    expect(page()).toBeTruthy();
    expect(label(tree.root)).not.toContain('This page could not be shown.');
    expect(quiet).toHaveBeenCalled();
  });
});
