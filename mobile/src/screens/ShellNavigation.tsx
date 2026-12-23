import {focus, icon, shape, space} from '../../../shared/ui/pulse';
import {EntryLayer} from '../components/ui/DetailModal';
import {PageBoundary} from '../components/ui/PageBoundary';
import {PulseMark} from '../components/ui/PulseMark';
import {PulseIcon} from '../components/ui/PulseIcon';
import {pulseText} from '../components/ui/typography';
import React, {useCallback, useDeferredValue, useEffect, useRef, useState} from 'react';
import {BackHandler, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useMobileLanguage} from '../i18n/mobile-language';
import {palette} from '../components/ui/palette';
import {RouteRefreshFrame} from '../components/ui/RouteRefresh';
import {focusAccessibility, useAccessibilityReturnFocus, type FocusTarget} from '../features/finance/accessibilityFocus';
import type {AddRequest} from '../features/finance/ManualTransactions';
import type {ShellDestination} from '@/features/auth/authModel';

export type Page = ShellDestination | 'more' | 'devices' | 'files' | 'budget' | 'wealth' | 'analysis' | 'categories';
import type {SpendingAnalysisScope, CategoryEvidence} from '../features/budget/AnalysisContent';
import type {EvidenceScope} from '../../../shared/pulse-navigation';
export type RouteScope = EvidenceScope & {period?: SpendingAnalysisScope; category?: CategoryEvidence};
type Route = RouteScope & {page: Page};
export type Open = (page: Page, scope?: RouteScope) => void;
const titles = {
  overview: 'Pulse', activity: 'Activity', review: 'Review', more: 'More',
  analysis: 'Ask your ledger', budget: 'Budget', accounts: 'Accounts', recurring: 'Recurring',
  settings: 'Settings', categories: 'Categories', capture: 'Notification capture',
  devices: 'Connected devices', files: 'Import and export', wealth: 'Wealth',
} as const satisfies Record<Page, string>;
const primary: Page[] = ['overview', 'activity', 'review', 'more'];
const ledgerLinks: Page[] = ['budget', 'recurring', 'wealth', 'accounts', 'categories', 'analysis'];
const settingsLinks: Page[] = ['capture', 'devices'];
const descriptions = {
  analysis: 'Spending patterns', budget: 'Category plans', accounts: 'Balances and bank connections', recurring: 'Upcoming payments',
  files: 'Statements and backups', settings: 'Appearance and reporting', categories: 'Ledger organization',
  capture: 'Automatic capture setup', devices: 'Ledger access', wealth: 'Assets and net worth',
} as const;

const financePages = new Set<Page>(['activity', 'overview']);
const retainedPages = new Set<Page>([...financePages, 'analysis', 'settings']);

function initialPath(page: Page): Route[] {
  return primary.includes(page) ? [{page}] : [{page: 'more'}, {page}];
}
function backPath(path: Route[]): Route[] {
  return path.length > 1 ? path.slice(0, -1) : [{page: 'overview'}];
}

function DirectoryRow({dark, title, description, onPress}: {dark: boolean; title: string; description?: typeof descriptions[keyof typeof descriptions]; onPress(target: FocusTarget): void}) {
  const p = palette(dark);
  const {t} = useMobileLanguage();
  const target = useRef<React.ComponentRef<typeof View>>(null);
  return <Pressable ref={target} accessibilityRole="button" onPress={() => onPress(target)} android_ripple={{color: p.ripple}}
    style={({pressed}) => [styles.row, {borderColor: p.border}, pressed && styles.pressed]}>
    <View style={styles.rowCopy}>
      <Text style={[styles.rowTitle, {color: p.text}]}>{title}</Text>
      {description && <Text style={[styles.description, {color: p.muted}]}>{t(description)}</Text>}
    </View>
    <View accessible={false} style={[styles.chevron, {borderColor: p.muted}]}/>
  </Pressable>;
}
type DirectoryProps = {dark: boolean; onOpen: Open; onAbout(): void};
function DirectorySection({dark, title, pages, onOpen, remember}: {dark: boolean; title: string; pages: Page[]; onOpen: Open; remember?(target: FocusTarget): void}) {
  const {t} = useMobileLanguage();
  return <>
    <Text accessibilityRole="header" style={[styles.section, {color: palette(dark).text}]}>{title}</Text>
    {pages.map(page => <DirectoryRow key={page} dark={dark} title={t(titles[page])} description={descriptions[page as keyof typeof descriptions]} onPress={target => {remember?.(target); onOpen(page);}}/>)}
  </>;
}
function MorePage({dark, onOpen, onAbout, onSignOut}: DirectoryProps & {onSignOut(): Promise<void>}) {
  const {t} = useMobileLanguage();
  const p = palette(dark);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try { await onSignOut(); } catch { setFailed(true); } finally { setBusy(false); }
  };
  return <>
    <DirectorySection dark={dark} title={t('Your ledger')} pages={ledgerLinks} onOpen={onOpen}/>
    <DirectorySection dark={dark} title={t('App and account')} pages={['files', 'settings']} onOpen={onOpen}/>
    <DirectoryRow dark={dark} title={t('About Border Ledger')} onPress={onAbout}/>
    <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled: busy}} onPress={() => {void signOut();}}
      android_ripple={{color: p.ripple}} style={styles.signOut}>
      <Text style={[styles.actionText, {color: p.error}]}>{t(busy ? 'Signing out…' : 'Sign out')}</Text>
    </Pressable>
    {failed && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{color: p.error}}>{t('Sign-out could not finish. Please try again.')}</Text>}
  </>;
}
function SettingsLinks({dark, onOpen, onAbout, visible}: DirectoryProps & {visible: boolean}) {
  const {t} = useMobileLanguage();
  const origin = useRef<FocusTarget | null>(null);
  const remember = (target: FocusTarget) => {origin.current = target;};
  useEffect(() => {
    if (!visible) return;
    focusAccessibility(origin.current);
    origin.current = null;
  }, [visible]);
  return <>
    <DirectorySection dark={dark} title={t('Ledger organization')} pages={['categories']} onOpen={onOpen} remember={remember}/>
    <DirectorySection dark={dark} title={t('Capture and access')} pages={settingsLinks} onOpen={onOpen} remember={remember}/>
    <DirectoryRow dark={dark} title={t('About Border Ledger')} onPress={onAbout}/>
  </>;
}
function BottomItem({page, active, dark, twoColumns, onSelect}: {page: Page; active: boolean; dark: boolean; twoColumns: boolean; onSelect(page: Page): void}) {
  const {t} = useMobileLanguage();
  const p = palette(dark);
  const [focused, setFocused] = useState(false);
  return <Pressable accessibilityRole="tab" accessibilityState={{selected: active}} onPress={() => onSelect(page)}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} android_ripple={{color: p.ripple}}
    style={({pressed}) => [styles.tab, twoColumns && styles.tabHalf, {borderColor: focused ? p.accent : 'transparent'}, pressed && styles.pressed]}>
    {/* On API 35 the corners turned square after switching tabs, so mount the indicator afresh. */}
    <View key={String(active)} style={[styles.indicator, twoColumns && styles.inlineIndicator, {backgroundColor: active ? p.selection : 'transparent'}]}>
      <PulseIcon name={page as 'overview' | 'activity' | 'review' | 'more'} size={22} color={active ? p.accent : p.muted}/>
      <Text style={[styles.tabText, {color: active ? p.accent : p.muted}, active && styles.activeText]}>{t(titles[page])}</Text>
    </View>
  </Pressable>;
}
function EntryAction({dark, onChoose, target}: {dark: boolean; onChoose(ref: FocusTarget): void; target: FocusTarget}) {
  const {t} = useMobileLanguage();

  const p = palette(dark);
  return <Pressable ref={target} accessibilityRole="button" accessibilityLabel={t('Add transaction')}
    onPress={() => onChoose(target)} android_ripple={{color: p.ripple, borderless: true, radius: shape.target / 2}}
    style={({pressed}) => [styles.entryButton, {backgroundColor: p.selection}, pressed && styles.pressed]}>
    <PulseIcon name="add" color={p.accent}/>
  </Pressable>;
}
type Props = {
  dark: boolean; initialDestination: ShellDestination; isFocused?: boolean; onAbout(): void; onSignOut(): Promise<void>;
  renderPage(page: Page, onOpen: Open, addRequest: AddRequest | null, scrollToTop: () => void, scope: RouteScope, visible: boolean, add: () => void): React.ReactNode;
};
function useHeaderLayout(page: Page, previous?: Route, actions?: React.ReactNode) {
  const {width, fontScale} = useWindowDimensions();
  if (!previous) return 'wrap';
  if (width / fontScale < 320) return 'stacked';
  return actions && !primary.includes(page) ? 'inline' : 'wrap';
}
function HeaderBackButton({previous,dark,back}:{previous?:Route;dark:boolean;back():void}){
  const {t} = useMobileLanguage();
  const p = palette(dark);
  if (!previous) return null;
  return <Pressable accessibilityRole="button" accessibilityLabel={t('Back to {value1}', {value1: t(titles[previous.page])})}
    onPress={back} android_ripple={{color: p.ripple}} style={styles.back}><PulseIcon name="back" color={p.text}/></Pressable>;
}
function StackedHeader({dark,backButton,actions,title}:{dark:boolean;backButton:React.ReactNode;actions?:React.ReactNode;title:string}){
  return <View style={[styles.header, styles.stackedHeader]}>
    {backButton}{actions}
    <Text accessibilityRole="header" style={[styles.stackedTitle, {color: palette(dark).text}]}>{title}</Text>
  </View>;
}
function PageHeader({page, previous, dark, back, actions}: {page: Page; previous?: Route; dark: boolean; back(): void; actions?: React.ReactNode}) {
  const {t} = useMobileLanguage();
  const p = palette(dark);
  const spending = page === 'overview';
  const title = t(spending ? 'Border Ledger' : titles[page]);
  const layout = useHeaderLayout(page, previous, actions);
  const backButton = <HeaderBackButton previous={previous} dark={dark} back={back}/>;
  if (layout === 'stacked') return <StackedHeader dark={dark} backButton={backButton} actions={actions} title={title}/>;
  const secondaryMenu = layout === 'inline';
  return <View style={[styles.header, secondaryMenu && styles.secondaryHeader, spending && {backgroundColor: p.chartField}]}>
    {spending && <PulseMark dark={dark}/>}
    {backButton}
    <Text accessibilityRole="header" style={[styles.title, secondaryMenu && styles.secondaryTitle, spending && styles.brand, previous && styles.pageTitle, {color: p.text}]}>{title}</Text>
    {actions}
  </View>;
}
function PageBody({route, previous, back, dark, onOpen, onAbout, onSignOut, renderPage, request, visible, onChoose}: DirectoryProps & Pick<Props, 'onSignOut' | 'renderPage'> & {route: Route; previous?: Route; back(): void; request: AddRequest | null; visible: boolean; onChoose(ref: FocusTarget): void}) {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const addTarget = useRef<React.ComponentRef<typeof View>>(null);
  const scrollToTop = useCallback(() => scroll.current?.scrollTo({y: 0, animated: false}), []);
  const {page} = route;
  const header = (actions?: React.ReactNode) => <PageHeader page={page} previous={previous} back={back} dark={dark} actions={actions}/>;
  const resetKey = `${page}:${JSON.stringify(previous ?? null)}:${visible}`;
  const content = (children: React.ReactNode) => <PageBoundary dark={dark} resetKey={resetKey}>{children}</PageBoundary>;
  if (financePages.has(page)) return <>{header(<EntryAction dark={dark} onChoose={onChoose} target={addTarget}/>)}{content(renderPage(page, onOpen, request, scrollToTop, route, visible, () => onChoose(addTarget)))}</>;
  return <RouteRefreshFrame dark={dark} scrollRef={scroll} contentStyle={page==='categories'?[styles.content,styles.categoryViewport]:styles.content} header={header}>
    {page === 'more' ? <MorePage dark={dark} onOpen={onOpen} onAbout={onAbout} onSignOut={onSignOut}/> : content(renderPage(page, onOpen, null, scrollToTop, route, visible, () => onChoose(addTarget)))}
    {page === 'settings' && <SettingsLinks dark={dark} onOpen={onOpen} onAbout={onAbout} visible={visible}/>}
  </RouteRefreshFrame>;
}

function useHardwareBack({isFocused,pathLength,selected,request,back}:{isFocused:boolean;pathLength:number;selected:Page;request:AddRequest|null;back():void}) {
  useEffect(() => {
    if (!isFocused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (request) {request.onClose(); return true;}
      if (pathLength === 1 && selected === 'overview') return false;
      back();
      return true;
    });
    return () => subscription.remove();
  }, [isFocused, pathLength, selected, request, back]);
}

function useShellNavigation(initialDestination: ShellDestination, isFocused: boolean) {
  const [path, setPath] = useState(() => initialPath(initialDestination));
  const [request, setRequest] = useState<AddRequest | null>(null);
  const {remember} = useAccessibilityReturnFocus(request !== null);
  const selected = path[path.length - 1].page;
  useEffect(() => setPath(initialPath(initialDestination)), [initialDestination]);
  useEffect(() => {setRequest(null);}, [path, isFocused]);
  const back = useCallback(() => setPath(backPath), []);
  useHardwareBack({isFocused, pathLength: path.length, selected, request, back});
  const open: Open = (page, scope) => setPath(previous => [...previous, {page, ...scope}]);
  const choose = (ref: FocusTarget) => {
    remember(ref);
    const next: AddRequest = {mode: 'manual', onAccounts: () => open('accounts'), onClose: () => setRequest(current => current === next ? null : current)};
    setRequest(current => current ?? next);
  };
  return {path, request, choose, back, open, select: (page: Page) => setPath([{page}])};
}

function sameRoute(before?: Route, after?: Route) {
  if (!before || !after) return before === after;
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].every(key => before[key as keyof Route] === after[key as keyof Route]);
}
const MountedPage = React.memo(PageBody, (before, after) => {
  const same = (['visible', 'renderPage', 'dark', 'request'] as const).every(key => before[key] === after[key]);
  return same && sameRoute(before.route, after.route) && sameRoute(before.previous, after.previous);
});

function PageSlot({route, path, index, ...props}: Omit<React.ComponentProps<typeof PageBody>, 'route' | 'visible' | 'previous'> & {route: Route; path: Route[]; index: number}) {
  const visible = index === path.length - 1;
  // Swap the pages at once. What each one does when shown or hidden follows in the next render.
  const settled = useDeferredValue(visible);
  if (!visible && !retainedPages.has(route.page)) return null;
  const previous = index < path.length ? path[index - 1] : undefined;
  // Never collapsed: gaining or losing this native view would reattach the page and rebuild its chart surface.
  return <View collapsable={false} style={visible ? styles.body : styles.hidden} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
    <MountedPage {...props} route={route} previous={previous} visible={settled} request={visible ? props.request : null}/>
  </View>;
}

function PageStack({path, ...props}: Omit<React.ComponentProps<typeof PageBody>, 'route' | 'visible' | 'previous'> & {path: Route[]}) {
  // Keep only visited finance tabs warm. A nested, scoped Activity has its own entry.
  const [visited, setVisited] = useState<Route[]>([]);
  const primaryPage = path[0].page;
  useEffect(() => {
    if (financePages.has(primaryPage)) setVisited(current => current.some(route => route.page === primaryPage) ? current : [...current, {page:primaryPage}]);
  }, [primaryPage]);
  const cached = visited.filter(route => route.page !== primaryPage);
  const slots = [...path, ...cached].map((route, index) => ({route, index, key: (index < path.length ? index : 0) + route.page}));
  // A fixed order, because Android detaches a page that moves among its siblings.
  slots.sort((a, b) => a.key < b.key ? -1 : 1);
  return slots.map(({key, ...slot}) => <PageSlot key={key} {...props} {...slot} path={path}/>);
}

export function ShellNavigation({dark, initialDestination, isFocused = true, onAbout, onSignOut, renderPage}: Props) {
  const {path, request, choose, back, open, select} = useShellNavigation(initialDestination, isFocused);
  const {width, fontScale} = useWindowDimensions();
  const twoColumns = width / fontScale < 280;
  const p = palette(dark);
  const activeTab = path[0].page;
  return <EntryLayer><SafeAreaView style={[styles.safe, {backgroundColor: p.background}]} edges={['top', 'bottom', 'left', 'right']}>
    <PageStack path={path} onChoose={choose} back={back} dark={dark} request={request} onOpen={open} onAbout={onAbout} onSignOut={onSignOut} renderPage={renderPage}/>
    <View accessibilityRole="tablist" style={[styles.bar, {borderColor: p.border, backgroundColor: p.background}]}>
      {primary.map(page => <BottomItem key={page} page={page} active={activeTab === page} dark={dark} twoColumns={twoColumns} onSelect={select}/>)}
    </View>
  </SafeAreaView></EntryLayer>;
}
const styles = StyleSheet.create({
  safe: {flex: 1}, body: {flex: 1}, hidden: {display: 'none'},
  header: {paddingHorizontal: space.gutter, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 16, rowGap: 6},
  stackedHeader: {justifyContent: 'space-between'},
  stackedTitle: {width: '100%', flexShrink: 0, ...pulseText.page, lineHeight: undefined},
  secondaryHeader: {flexWrap: 'nowrap'},
  secondaryTitle: {flexBasis: 0, flexShrink: 1},
  // The 34 dp line cuts the tail of a "g", so the font sets its own height.
  title: {flexGrow: 1, flexShrink: 0, maxWidth: '100%', ...pulseText.page, lineHeight: undefined},
  pageTitle: {...pulseText.section, fontSize: 22},
  back: {minWidth: shape.target, minHeight: shape.target, justifyContent: 'center'},
  content: {width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: space.gutter, paddingBottom: 32},
  categoryViewport: {flex: 1, paddingBottom: 0},
  brand: pulseText.amount,
  entryButton: {minWidth: shape.target, minHeight: shape.target, justifyContent: 'center', alignItems: 'center', borderRadius: shape.target / 2},
  actionText: pulseText.amount,
  section: {...pulseText.section, marginTop: space.section, marginBottom: space.related},
  row: {minHeight: 54, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 16, borderBottomWidth: StyleSheet.hairlineWidth},
  rowCopy: {flex: 1}, rowTitle: pulseText.body,
  description: {...pulseText.support, marginTop: space.grid},
  chevron: {width: 8, height: 8, borderTopWidth: icon.stroke, borderRightWidth: icon.stroke, transform: [{rotate: '45deg'}], marginEnd: 4},
  signOut: {alignSelf: 'flex-start', minHeight: shape.target, justifyContent: 'center', marginTop: 18},
  bar: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', paddingHorizontal: 8, paddingVertical: 4, borderTopWidth: StyleSheet.hairlineWidth},
  tab: {flex: 1, minWidth: shape.target, minHeight: shape.target, alignItems: 'center', justifyContent: 'center', paddingHorizontal: focus.offset, paddingVertical: focus.offset, borderWidth: focus.width, borderRadius: 18},
  tabHalf: {flexBasis: '50%', flexGrow: 0, flexShrink: 0, flexDirection: 'row', flexWrap: 'wrap', columnGap: space.related, alignContent: 'center'},
  inlineIndicator: {flexDirection: 'row', flexWrap: 'wrap', columnGap: space.related},
  indicator: {alignSelf: 'stretch', gap: 2, paddingVertical: 6, paddingHorizontal: space.grid, borderRadius: 16, alignItems: 'center', justifyContent: 'center'},
  tabText: {...pulseText.support, textAlign: 'center'},
  activeText: {fontFamily: pulseText.section.fontFamily}, pressed: {opacity: 0.7},
});
