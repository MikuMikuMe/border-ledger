import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateSnapshot } from '../mobile/src/native/specs/NativeAppUpdate';

const require = createRequire(new URL('../mobile/package.json', import.meta.url));
const React = require('react');
const { act, create } = require('react-test-renderer');

const bridge = vi.hoisted(() => ({
  check: vi.fn(), download: vi.fn(), later: vi.fn(), cancel: vi.fn(), install: vi.fn(), openSettings: vi.fn(),
  listener: undefined as ((snapshot: UpdateSnapshot) => void) | undefined,
  windowEvents: new Map<string, () => void>(),
  announce: vi.fn(),
}));

vi.mock('../mobile/node_modules/react-native/index.js', () => ({
  AccessibilityInfo: { announceForAccessibility: bridge.announce, setAccessibilityFocus: vi.fn() },
  AppState: { addEventListener: (name: string, listener: () => void) => {
    bridge.windowEvents.set(name, listener);
    return { remove: () => bridge.windowEvents.delete(name) };
  } },
  Keyboard: { isVisible: () => false, addListener: (name: string, listener: () => void) => {
    bridge.windowEvents.set(name, listener);
    return { remove: () => bridge.windowEvents.delete(name) };
  } },
  KeyboardAvoidingView: 'KeyboardAvoidingView', Modal: 'Modal', Pressable: 'Pressable', ScrollView: 'ScrollView',
  StatusBar: 'StatusBar', StyleSheet: { create: (styles: unknown) => styles }, Text: 'Text', View: 'View',
  findNodeHandle: () => null,
}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({top:0,bottom:0,left:0,right:0}) }));
vi.mock('@/components/ui/text', () => ({ Text: 'Text' }));
vi.mock('@/features/auth/presentationPolicy', () => ({ statusBarStyle: () => 'dark-content' }));
vi.mock('../mobile/src/native/specs/NativePreferences', () => ({
  default: { getConstants: () => ({ versionCode: '420137', versionName: '9.41' }) },
}));
vi.mock('../mobile/src/native/specs/NativeAppUpdate', () => ({
  default: { ...bridge, onChanged: (listener: (snapshot: UpdateSnapshot) => void) => {
    bridge.listener = listener;
    return { remove: () => { bridge.listener = undefined; } };
  } },
}));

const { AppUpdateCenter } = await import('../mobile/src/features/update/AppUpdateCenter');
const { AboutScreen } = await import('../mobile/src/screens/AboutScreen');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

let tree: any;
let state: UpdateSnapshot;

const update = (phase: string, values: Partial<UpdateSnapshot> = {}): UpdateSnapshot => ({
  phase, versionName: '9.42', versionCode: '420138', totalBytes: 100_000_000, downloadedBytes: 0, message: '', ...values,
});
const noUpdate = (phase: string, message = '') => update(phase, { versionName: '', versionCode: '', totalBytes: 0, message });
const emit = (snapshot: UpdateSnapshot) => act(() => { state = snapshot; bridge.listener?.(snapshot); });

function content(props: { active?: boolean; sensitive?: boolean; about?: boolean } = {}) {
  return React.createElement(AppUpdateCenter, {
    active: true, sensitive: false, about: false, dark: false, ...props,
  }, props.about ? React.createElement(AboutScreen) : null);
}

const mount = async (props?: Parameters<typeof content>[0]) => {
  await act(async () => { tree = create(content(props)); });
};
const button = (label: string) => tree.root.findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === label);
const press = async (label: string) => act(async () => { button(label)[0].props.onPress(); });
const modal = () => tree.root.findAllByType('Modal');
const copy = (label: string) => tree.root.findAll((node: any) => node.type === 'Text' && node.children.join('') === label);

beforeEach(() => {
  vi.resetAllMocks();
  state = update('available');
  bridge.check.mockImplementation(async () => state);
  bridge.later.mockImplementation(async () => { state = update('deferred'); return state; });
  bridge.download.mockResolvedValue(update('downloading'));
  bridge.cancel.mockResolvedValue(update('available', { message: 'Download canceled.' }));
  bridge.install.mockResolvedValue(update('installing'));
  bridge.openSettings.mockResolvedValue(update('permission'));
});

afterEach(() => { if (tree) act(() => tree.unmount()); tree = undefined; });

describe('Android app update controls', () => {
  it('defers an offered release without downloading and can offer a higher release later', async () => {
    await mount();
    expect(bridge.check).toHaveBeenCalledExactlyOnceWith(false);
    expect(modal()).toHaveLength(1);
    await press('Later');
    expect(bridge.later).toHaveBeenCalledOnce();
    expect(bridge.download).toHaveBeenCalledTimes(0);
    await act(async () => { tree.update(content({ active: false })); });
    await act(async () => { tree.update(content()); });
    expect(modal()).toHaveLength(0);
    emit(update('available', { versionCode: '420139', versionName: '9.43' }));
    expect(copy('Version 9.43')).toHaveLength(1);
    expect(button('Download update')).toHaveLength(1);
  });

  it.each(['420136', '420137'])('does not offer installed or older build %s', async (versionCode) => {
    state = update('available', { versionCode });
    await mount();
    expect(modal()).toHaveLength(0);
    expect(button('Download update')).toHaveLength(0);
  });

  it('accepts the update once and presents byte progress with coarse announcements', async () => {
    await mount();
    const onPress = button('Download update')[0].props.onPress;
    await act(async () => { onPress(); onPress(); });
    expect(bridge.download).toHaveBeenCalledOnce();
    emit(update('downloading', { downloadedBytes: 31_000_000 }));
    emit(update('downloading', { downloadedBytes: 38_000_000 }));
    const progress = tree.root.findAll((node: any) => node.type === 'View' && node.props.accessibilityRole === 'progressbar')[0];
    expect(progress.props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 38 });
    expect(copy('38,000,000 of 100,000,000 bytes · 38%')).toHaveLength(1);
    expect(bridge.announce).toHaveBeenCalledTimes(1);
    await press('Cancel download');
    expect(bridge.cancel).toHaveBeenCalledOnce();
    expect(bridge.install).toHaveBeenCalledTimes(0);
    expect(copy('Download canceled.')).toHaveLength(1);
  });

  it('opens the installer once and allows an explicit retry after Android cancellation', async () => {
    await mount();
    await press('Download update');
    await act(async () => { bridge.listener?.(update('ready')); });
    expect(bridge.install).toHaveBeenCalledOnce();
    emit(update('ready', { message: 'Installation canceled.' }));
    expect(bridge.install).toHaveBeenCalledOnce();
    expect(copy('Installation canceled.')).toHaveLength(1);
    await press('Open installer');
    expect(bridge.install).toHaveBeenCalledTimes(2);
  });

  it('restores progress in the foreground and leaves a deferred installer handoff explicit', async () => {
    await mount();
    await press('Download update');
    await act(async () => { tree.update(content({ active: false })); });
    emit(update('downloading', { downloadedBytes: 67_000_000 }));
    expect(modal()).toHaveLength(0);
    await act(async () => { tree.update(content()); });
    expect(copy('67,000,000 of 100,000,000 bytes · 67%')).toHaveLength(1);
    await act(async () => { tree.update(content({ active: false })); });
    emit(update('ready'));
    await act(async () => { tree.update(content()); });
    expect(bridge.install).toHaveBeenCalledTimes(0);
    expect(button('Open installer')).toHaveLength(1);
  });

  it('waits for sign-in and other windows to release focus', async () => {
    await mount({ sensitive: true });
    act(() => { bridge.windowEvents.get('blur')?.(); });
    act(() => { bridge.windowEvents.get('keyboardDidShow')?.(); });
    await act(async () => { tree.update(content()); });
    expect(modal()).toHaveLength(0);
    act(() => { bridge.windowEvents.get('focus')?.(); });
    expect(modal()).toHaveLength(0);
    act(() => { bridge.windowEvents.get('keyboardDidHide')?.(); });
    expect(modal()).toHaveLength(1);
    act(() => { bridge.windowEvents.get('blur')?.(); });
    expect(modal()).toHaveLength(1);
  });

  it('shows permission help and opens Android settings from an explicit action', async () => {
    state = update('permission');
    await mount();
    expect(copy('Allow installs from Border Ledger in Android settings, then return here.')).toHaveLength(1);
    await press('Open Android settings');
    expect(bridge.openSettings).toHaveBeenCalledOnce();
    expect(bridge.install).toHaveBeenCalledTimes(0);
  });

  it('checks from About, shows a network error, and reports when the app is current', async () => {
    state = noUpdate('idle');
    await mount({ about: true });
    bridge.check.mockResolvedValueOnce(noUpdate('error', 'No internet connection.'));
    await press('Check for updates');
    expect(bridge.check).toHaveBeenLastCalledWith(true);
    expect(copy('No internet connection.')).toHaveLength(1);
    bridge.check.mockResolvedValueOnce(noUpdate('current'));
    await press('Retry update check');
    expect(copy('Border Ledger is up to date.')).toHaveLength(1);
  });

  it('manually reopens a deferred release and retries a failed download in About', async () => {
    state = update('deferred');
    await mount({ about: true });
    expect(button('Download update')).toHaveLength(0);
    bridge.check.mockResolvedValueOnce(update('available'));
    await press('Check for updates');
    expect(modal()).toHaveLength(0);
    expect(copy('Version 9.42')).toHaveLength(1);
    await press('Download update');
    emit(update('error', { message: 'Check your connection and retry.' }));
    expect(copy('Check your connection and retry.')).toHaveLength(1);
    await press('Retry download');
    expect(bridge.download).toHaveBeenCalledTimes(2);
  });

  it('keeps new progress events when a stale start response arrives afterward', async () => {
    await mount();
    let finish: (value: UpdateSnapshot) => void = () => {};
    bridge.download.mockImplementationOnce(() => new Promise<UpdateSnapshot>(resolve => { finish = resolve; }));
    await press('Download update');
    emit(update('downloading', { downloadedBytes: 73_000_000 }));
    await act(async () => { finish(update('downloading')); });
    expect(copy('73,000,000 of 100,000,000 bytes · 73%')).toHaveLength(1);
  });
});
