import {focus, icon, shape, space} from '../../../shared/ui/pulse';
import {EntryLayer} from '../components/ui/DetailModal';
import {PulseMark} from '../components/ui/PulseMark';
import {pulseText} from '../components/ui/typography';
import React, {useCallback, useEffect, useRef, useState} from 'react';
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
function ShellIcon({page, color}: {page: Page | 'add'; color: string}) {
  const stroke = {backgroundColor: color, borderRadius: 2, height: icon.stroke};
  const box = {borderColor: color, borderWidth: icon.stroke, borderRadius: 3};
  return <View accessible={false} pointerEvents="none" style={styles.glyph}>
    {page === 'overview' && [9, 19, 13, 17].map(height => <View key={height} style={[stroke, {width: 2.5, height, alignSelf: 'flex-end'}]}/>)}
    {page === 'activity' && <View style={{gap: 4}}>
      {[18, 14, 18].map((width, index) => <View key={index} style={[stroke, {width}]}/>)}
    </View>}
    {page === 'review' && <View style={[box, {width: 19, height: 19, alignItems: 'center'}]}>
      <View style={{width: 10, height: 6, marginTop: 3, borderColor: color, borderBottomWidth: icon.stroke, borderLeftWidth: icon.stroke, transform: [{rotate: '-45deg'}]}}/>
    </View>}
    {page === 'more' && [0,1,2].map(i => <View key={i} style={[stroke, {width: 4, height: 4}]}/>)}
    {page === 'add' && <><View style={[stroke, {width: 18}]}/><View style={[stroke, {width: 18, position: 'absolute', transform: [{rotate:'90deg'}]}]}/></>}
  </View>;
}
function BottomItem({page, active, dark, twoColumns, onSelect}: {page: Page; active: boolean; dark: boolean; twoColumns: boolean; onSelect(page: Page): void}) {
  const {t} = useMobileLanguage();
  const p = palette(dark);
  const [focused, setFocused] = useState(false);
  return <Pressable accessibilityRole="tab" accessibilityState={{selected: active}} onPress={() => onSelect(page)}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} android_ripple={{color: p.ripple}}
    style={({pressed}) => [styles.tab, twoColumns && styles.tabHalf, {borderColor: focused ? p.accent : 'transparent'}, pressed && styles.pressed]}>
    <View style={[styles.indicator, twoColumns && styles.inlineIndicator, {backgroundColor: active ? p.selection : 'transparent'}]}><ShellIcon page={page} color={active ? p.accent : p.muted}/></View>
    <Text style={[styles.tabText, {color: active ? p.accent : p.muted}, active && styles.activeText]}>{t(titles[page])}</Text>
  </Pressable>;
}
function EntryAction({dark, onChoose, target}: {dark: boolean; onChoose(ref: FocusTarget): void; target: FocusTarget}) {
  const {t} = useMobileLanguage();

  const p = palette(dark);
  return <Pressable ref={target} accessibilityRole="button" accessibilityLabel={t('Add transaction')}
    onPress={() => onChoose(target)} android_ripple={{color: p.ripple}}
    style={({pressed}) => [styles.entryButton, {backgroundColor: p.selection}, pressed && styles.pressed]}>
    <ShellIcon page="add" color={p.accent}/>
  </Pressable>;
}
type Props = {
  dark: boolean; initialDestination: ShellDestination; isFocused?: boolean; onAbout(): void; onSignOut(): Promise<void>;
  renderPage(page: Page, onOpen: Open, addRequest: AddRequest | null, scrollToTop: () => void, scope: RouteScope, visible: boolean, add: () => void): React.ReactNode;
};
function useHeaderLayout(title: string, page: Page, previous?: Route, actions?: React.ReactNode) {
  const {width, fontScale} = useWindowDimensions();
  if (!previous) return 'wrap';
  if (width / fontScale < 320 || title.length > 12) return 'stacked';
  return actions && !primary.includes(page) ? 'inline' : 'wrap';
}
function HeaderBackButton({previous,dark,back}:{previous:Route;dark:boolean;back():void}){
  const {t} = useMobileLanguage();
  const p = palette(dark);
  return <Pressable accessibilityRole="button" accessibilityLabel={t('Back to {value1}', {value1: t(titles[previous.page])})}
    onPress={back} android_ripple={{color: p.ripple}} style={styles.back}><Text style={[styles.actionText, {color: p.accent}]}>{t('Back')}</Text></Pressable>;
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
  const layout = useHeaderLayout(title, page, previous, actions);
  const backButton = previous ? <HeaderBackButton previous={previous} dark={dark} back={back}/> : null;
  if (layout === 'stacked') return <StackedHeader dark={dark} backButton={backButton} actions={actions} title={title}/>;
  const secondaryMenu = layout === 'inline';
  return <View style={[styles.header, secondaryMenu && styles.secondaryHeader, spending && {backgroundColor: p.chartField}]}>
    {spending && <PulseMark color={p.accent}/>}
    {backButton}
    <Text accessibilityRole="header" style={[styles.title, secondaryMenu && styles.secondaryTitle, spending && styles.brand, {color: p.text}]}>{title}</Text>
    {actions}
  </View>;
}
function PageBody({route, previous, back, dark, onOpen, onAbout, onSignOut, renderPage, request, visible, onChoose}: DirectoryProps & Pick<Props, 'onSignOut' | 'renderPage'> & {route: Route; previous?: Route; back(): void; request: AddRequest | null; visible: boolean; onChoose(ref: FocusTarget): void}) {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const addTarget = useRef<React.ComponentRef<typeof View>>(null);
  const scrollToTop = useCallback(() => scroll.current?.scrollTo({y: 0, animated: false}), []);
  const {page} = route;
  const header = (actions?: React.ReactNode) => visible && <PageHeader page={page} previous={previous} back={back} dark={dark} actions={actions}/>;
  if (financePages.has(page)) return <>{visible && header(<EntryAction dark={dark} onChoose={onChoose} target={addTarget}/>)}{renderPage(page, onOpen, request, scrollToTop, route, visible, () => onChoose(addTarget))}</>;
  return <RouteRefreshFrame dark={dark} scrollRef={scroll} contentStyle={page==='categories'?[styles.content,styles.categoryViewport]:styles.content} header={header}>
    {page === 'more' ? <MorePage dark={dark} onOpen={onOpen} onAbout={onAbout} onSignOut={onSignOut}/> : renderPage(page, onOpen, null, scrollToTop, route, visible, () => onChoose(addTarget))}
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

const MountedPage = React.memo(PageBody, (before, after) => {
  if (before.visible || after.visible) return false;
  return before.route === after.route && before.renderPage === after.renderPage && before.dark === after.dark;
});

function PageSlot({route, path, index, ...props}: Omit<React.ComponentProps<typeof PageBody>, 'route' | 'visible' | 'previous'> & {route: Route; path: Route[]; index: number}) {
  const visible = index === path.length - 1;
  if (!visible && !retainedPages.has(route.page)) return null;
  const previous = index < path.length ? path[index - 1] : undefined;
  return <View style={visible ? styles.body : styles.hidden} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
    <MountedPage {...props} route={route} previous={previous} visible={visible} request={visible ? props.request : null}/>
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
  return [...path, ...cached].map((route, index) => (
    <PageSlot key={(index < path.length ? index : 0) + route.page} {...props} route={route} path={path} index={index}/>
  ));
}

export function ShellNavigation({dark, initialDestination, isFocused = true, onAbout, onSignOut, renderPage}: Props) {
  const {path, request, choose, back, open, select} = useShellNavigation(initialDestination, isFocused);
  const {width, fontScale} = useWindowDimensions();
  const twoColumns = width / fontScale < 280;
  const p = palette(dark);
  const activeTab = path[0].page;
  return <EntryLayer><SafeAreaView style={[styles.safe, {backgroundColor: p.background}]} edges={['top', 'bottom', 'left', 'right']}>
    <PageStack path={path} onChoose={choose} back={back} dark={dark} request={request} onOpen={open} onAbout={onAbout} onSignOut={onSignOut} renderPage={renderPage}/>
    <View accessibilityRole="tablist" style={[styles.bar, {borderColor: p.border, backgroundColor: p.surface}]}>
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
  title: {flexGrow: 1, flexShrink: 0, maxWidth: '100%', ...pulseText.page},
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
  bar: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', paddingHorizontal: 6, paddingVertical: 2, borderTopWidth: StyleSheet.hairlineWidth},
  tab: {flex: 1, minWidth: shape.target, minHeight: shape.target, alignItems: 'center', justifyContent: 'center', paddingHorizontal: focus.offset, paddingVertical: focus.offset, borderWidth: focus.width, borderRadius: 6},
  tabHalf: {flexBasis: '50%', flexGrow: 0, flexShrink: 0, flexDirection: 'row', flexWrap: 'wrap', columnGap: space.related, alignContent: 'center'},
  inlineIndicator: {width: 32, marginBottom: 0},
  indicator: {width: 52, height: 32, marginBottom: 2, borderRadius: 16, alignItems: 'center', justifyContent: 'center'},
  glyph: {width: icon.size, height: icon.size, flexDirection: 'row', gap: 3, alignItems: 'center', justifyContent: 'center'},
  tabText: {...pulseText.support, textAlign: 'center'},
  activeText: {fontFamily: pulseText.section.fontFamily}, pressed: {opacity: 0.7},
});
