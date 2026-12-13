import {useMobileLanguage} from '../i18n/mobile-language';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {focusAccessibility, useAccessibilityReturnFocus, type FocusTarget} from '../features/finance/accessibilityFocus';
import {palette} from '../components/ui/palette';
import type {AddRequest} from '../features/finance/ManualTransactions';

import type {ShellDestination} from '@/features/auth/authModel';

export type Page = ShellDestination | 'more' | 'devices' | 'files' | 'budget' | 'wealth' | 'analysis' | 'categories';
const titles = {
  analysis: 'AI analysis', budget: 'Budget', overview: 'Overview', activity: 'Activity', review: 'Review', more: 'More',
  accounts: 'Accounts', recurring: 'Recurring', settings: 'Settings', categories: 'Categories',
  capture: 'Notification capture', devices: 'Connected devices', files: 'Import and export', wealth: 'Wealth',
} as const satisfies Record<Page, string>;
const pageHeading = {...titles, overview: 'Spending'} as const;
const primary: Page[] = ['overview', 'activity', 'review', 'more'];
const ledgerLinks: Page[] = ['analysis', 'budget', 'accounts', 'recurring', 'wealth'];
const organizationLinks: Page[] = ['categories'];
const settingsLinks: Page[] = ['capture', 'devices'];
const descriptions = {
  analysis: 'Spending patterns', budget: 'Category plans', accounts: 'Balances and bank connections', recurring: 'Upcoming payments',
  files: 'Statements and backups', settings: 'Appearance and reporting',
  capture: 'Automatic capture setup', devices: 'Ledger access', wealth: 'Assets and net worth',
} as const satisfies Partial<Record<Page, string>>;
export function initialPath(destination: Page): Page[] {
  return primary.includes(destination) ? [destination] : ['more', destination];
}
export function backPath(path: Page[]): Page[] {
  return path.length > 1 ? path.slice(0, -1) : ['overview'];
}
function NavigationRow({page, dark, onOpen}: {page: Page; dark: boolean; onOpen(page: Page): void}) {
  const {t:translateUi}=useMobileLanguage();
  const description=Object.hasOwn(descriptions,page)?descriptions[page as keyof typeof descriptions]:undefined;
  return <Pressable accessibilityRole="button" onPress={() => onOpen(page)} style={({pressed}) => [styles.row, themeStyles[Number(dark)].rule, pressed && styles.pressed]}>
    <Text style={[styles.rowTitle, themeStyles[Number(dark)].text]}>{translateUi(titles[page])}</Text>
    {description ? <Text style={[styles.description, themeStyles[Number(dark)].muted]}>{translateUi(description)}</Text> : null}
  </Pressable>;
}
function BottomItem({page, active, dark, onSelect}: {page: Page; active: boolean; dark: boolean; onSelect(page: Page): void}) {
  const {t:translateUi}=useMobileLanguage();
  const p = palette(dark);
  const [focused, setFocused] = useState(false);
  return <Pressable accessibilityRole="tab" accessibilityState={{selected: active}} onPress={() => onSelect(page)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={({pressed}) => [styles.tab, {borderColor: focused ? p.accent : 'transparent'}, active && {backgroundColor: p.selected}, pressed && styles.pressed]}>
    <Text style={[styles.tabText, {color: p.muted}, active && [styles.activeText, {color: p.accent}]]}>{translateUi(titles[page])}</Text>
  </Pressable>;
}
function BottomBar({selected, dark, onSelect, hidden}: {selected: Page; dark: boolean; onSelect(page: Page): void; hidden: boolean}) {
  const active = primary.includes(selected) ? selected : 'more';
  return <View accessibilityRole="tablist" importantForAccessibility={hidden ? "no-hide-descendants" : "auto"} style={[styles.bar, themeStyles[Number(dark)].rule, {backgroundColor: palette(dark).surface}]}>
    {primary.map(page => <BottomItem key={page} page={page} active={active === page} dark={dark} onSelect={onSelect}/>)}
  </View>;
}
type Props = {
  dark: boolean;
  initialDestination: ShellDestination;
  isFocused?: boolean;
  onAbout(): void;
  onSignOut(): Promise<void>;
  renderPage(page: Page, onOpen: (page: Page) => void, addRequest: AddRequest | null, scrollToTop: () => void): React.ReactNode;
};
function MorePage({dark, onOpen, onAbout, onSignOut, busy, status}: {dark: boolean; onOpen(page: Page): void; onAbout(): void; onSignOut(): void; busy: boolean; status: string}) {
  const {t:translateUi}=useMobileLanguage();

  return <>
    <NavigationRow page="files" dark={dark} onOpen={onOpen}/>
    <NavigationRow page="settings" dark={dark} onOpen={onOpen}/>
    <Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>{translateUi("Your ledger")}</Text>
    {ledgerLinks.map(page => <NavigationRow key={page} page={page} dark={dark} onOpen={onOpen}/>)}
    <Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>{translateUi("App and account")}</Text>
    <AboutLink dark={dark} onAbout={onAbout}/>
    <Pressable accessibilityRole="button" accessibilityState={{disabled: busy}} disabled={busy} onPress={onSignOut} android_ripple={themeStyles[Number(dark)].ripple} style={[styles.row, themeStyles[Number(dark)].rule]}><Text style={[styles.signOut, themeStyles[Number(dark)].error]}>{busy ? translateUi("Signing out…") : translateUi("Sign out")}</Text></Pressable>
    {status ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.signOut, themeStyles[Number(dark)].error]}>{status}</Text> : null}
  </>;
}
function useShellPath(initialDestination: ShellDestination, isFocused: boolean, menuOpen: boolean, closeMenu: () => void) {
  const [path, setPath] = useState<Page[]>(() => initialPath(initialDestination));
  const selected = path[path.length - 1];
  useEffect(() => setPath(initialPath(initialDestination)), [initialDestination]);
  useEffect(() => {
    if (!isFocused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuOpen) { closeMenu(); return true; }
      if (path.length === 1 && selected === 'overview') return false;
      setPath(backPath(path));
      return true;
    });
    return () => subscription.remove();
  }, [isFocused, path, selected, menuOpen, closeMenu]);
  return {path, setPath, selected};
}
function AboutLink({dark, onAbout}: {dark: boolean; onAbout(): void}) {
  const {t:translateUi}=useMobileLanguage();

  const theme = themeStyles[Number(dark)];
  return <Pressable accessibilityRole="button" onPress={onAbout} android_ripple={theme.ripple} style={[styles.row, theme.rule]}><Text style={[styles.rowTitle, theme.text]}>{translateUi("About Border Ledger")}</Text></Pressable>;
}
function SettingsLinks({dark, onOpen, onAbout}: {dark: boolean; onOpen(page: Page): void; onAbout(): void}) {
  const {t:translateUi}=useMobileLanguage();

  return <>
    <Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>{translateUi("Ledger organization")}</Text>
    {organizationLinks.map(page => <NavigationRow key={page} page={page} dark={dark} onOpen={onOpen}/>)}
    <Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>{translateUi("Capture and access")}</Text>
    {settingsLinks.map(page => <NavigationRow key={page} page={page} dark={dark} onOpen={onOpen}/>)}
    <Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>{translateUi("App information")}</Text>
    <AboutLink dark={dark} onAbout={onAbout}/>
  </>;
}
const addChoices = [['manual', 'Enter manually'], ['scan', 'Scan receipt']] as const;
const addActionLabel = 'Add transaction';
type AddChoice = AddRequest['mode'];
function QuickAddMenu({dark, onChoose}: {dark: boolean; onChoose(mode: AddChoice): void}) {
  const {t:translateUi}=useMobileLanguage();
  const firstOption = useRef<React.ComponentRef<typeof View>>(null);
  useEffect(() => {
    const timer = setTimeout(() => focusAccessibility(firstOption), 0);
    return () => clearTimeout(timer);
  }, []);
  return <>{addChoices.map(([mode, label]) => <Pressable key={mode} ref={mode === 'manual' ? firstOption : undefined} accessibilityRole="button" accessibilityLabel={translateUi(label)} onPress={() => onChoose(mode)} style={({pressed}) => [styles.addMenu, {backgroundColor: palette(dark).surface, borderColor: palette(dark).border}, pressed && styles.pressed]}>
    <Text style={[styles.addLabel, themeStyles[Number(dark)].text]}>{translateUi(label)}</Text>
  </Pressable>)}</>;
}
function QuickAdd({dark, open, onToggle, trigger, remember}: {dark: boolean; open: boolean; onToggle(open: boolean): void; trigger: FocusTarget; remember(ref: FocusTarget): void}) {
  const {t:translateUi}=useMobileLanguage();
  const p = palette(dark);
  return <Pressable
    ref={trigger}
    accessibilityRole="button"
    accessibilityLabel={translateUi(addActionLabel)}
    accessibilityState={{expanded: open}}
    onPress={() => {if (!open) remember(trigger); onToggle(!open);}}
    style={({pressed}) => [styles.addButton, {backgroundColor: p.accent}, pressed && styles.addButtonPressed]}
  >
    <Text style={[styles.addLabel, styles.addButtonLabel, {color: p.onAccent}]}>{translateUi(addActionLabel)}</Text>
  </Pressable>;
}
function useAddRequest(selected: Page, isFocused: boolean, closeMenu: () => void, onAccounts: () => void) {
  const [request, setRequest] = useState<AddRequest | null>(null);
  const {remember} = useAccessibilityReturnFocus(request !== null);
  useEffect(() => { closeMenu(); setRequest(null); }, [selected, isFocused, closeMenu]);
  const choose = (mode: AddChoice, ref: FocusTarget) => {
    closeMenu();
    remember(ref);
    const next: AddRequest = {
      mode,
      onClose: () => setRequest(current => current === next ? null : current),
      onAccounts,
    };
    setRequest(current => current ?? next);
  };
  return {request, choose};
}
function HeaderContent({title, dark, accessibility, children}: React.PropsWithChildren<{title: string; dark: boolean; accessibility: 'auto' | 'no-hide-descendants'}>) {
  const {width, fontScale} = useWindowDimensions();
  const titleNeedsOwnLine = width < 280 * fontScale;
  return <View style={styles.headerContent}>
    <Text importantForAccessibility={accessibility} accessibilityRole="header" style={[styles.title, titleNeedsOwnLine && styles.fullWidthTitle, themeStyles[Number(dark)].text]}>{title}</Text>
    {children}
  </View>;
}
export function ShellNavigation({dark, initialDestination, isFocused = true, onAbout, onSignOut, renderPage}: Props) {
  const {t:translateUi}=useMobileLanguage();

  const [menuOpen, setMenuOpen] = useState(false);
  const [headerBottom, setHeaderBottom] = useState(0);
  const addTrigger = useRef<React.ComponentRef<typeof View>>(null);
  const {remember, suppress} = useAccessibilityReturnFocus(menuOpen);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const {path, setPath, selected} = useShellPath(initialDestination, isFocused, menuOpen, closeMenu);
  const {request: addRequest, choose: chooseAdd} = useAddRequest(selected, isFocused, closeMenu, () => setPath(['more', 'accounts']));
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const canGoBack = path.length > 1;
  const scrollToTop = useCallback(() => scroll.current?.scrollTo({y: 0, animated: false}), []);
  useEffect(scrollToTop, [selected, scrollToTop]);
  const open = (page: Page) => setPath(previous => [...previous, page]);
  const signOut = async () => {
    if (busy) return;
    setBusy(true); setStatus('');
    try { await onSignOut(); } catch { setStatus(translateUi("Sign-out could not finish. Please try again.")); }
    finally { setBusy(false); }
  };
  const selectAdd = (mode: AddChoice) => {
    suppress();
    chooseAdd(mode, addTrigger);
  };
  const backgroundAccessibility = menuOpen ? "no-hide-descendants" : "auto";
  return <SafeAreaView style={[styles.safe, themeStyles[Number(dark)].safe]} edges={['top', 'bottom', 'left', 'right']}>
    <View style={styles.header} onLayout={({nativeEvent: {layout}}) => setHeaderBottom(layout.y + layout.height)}>
      {canGoBack ? <Pressable importantForAccessibility={backgroundAccessibility} accessibilityRole="button" accessibilityLabel={translateUi("Back to {value1}", {value1: translateUi(pageHeading[path[path.length - 2]])})} onPress={() => setPath(backPath(path))} android_ripple={themeStyles[Number(dark)].ripple} style={styles.back}><Text style={[styles.backText, themeStyles[Number(dark)].text]}>{translateUi("Back")}</Text></Pressable> : null}
      <HeaderContent title={translateUi(pageHeading[selected])} dark={dark} accessibility={backgroundAccessibility}>
        {selected === 'activity' ? <QuickAdd dark={dark} open={menuOpen} onToggle={setMenuOpen} trigger={addTrigger} remember={remember}/> : null}
      </HeaderContent>
    </View>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" importantForAccessibility={backgroundAccessibility} style={styles.mainScroll} contentContainerStyle={styles.content}>
      {selected === 'more' ? <MorePage dark={dark} onOpen={open} onAbout={onAbout} onSignOut={() => {void signOut();}} busy={busy} status={status}/> : renderPage(selected, open, addRequest, scrollToTop)}
      {selected === 'settings' ? <SettingsLinks dark={dark} onOpen={open} onAbout={onAbout}/> : null}

    </ScrollView>
    <BottomBar selected={selected} dark={dark} hidden={menuOpen} onSelect={page => setPath([page])}/>
    {menuOpen ? <>
      <Pressable accessible={false} importantForAccessibility="no" accessibilityLabel={translateUi("Dismiss add menu")} onPress={closeMenu} style={[styles.menuBackdrop, {top: headerBottom}]}/>
      <View pointerEvents="box-none" style={[styles.addPopover, {top: headerBottom + 4}]}><QuickAddMenu dark={dark} onChoose={selectAdd}/></View>
    </> : null}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: {flex: 1},
  header: {paddingHorizontal: 22, paddingVertical: 8, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 16},
  headerContent: {flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 8},
  title: {flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontFamily: 'Newsreader', fontSize: 34, lineHeight: 39},
  fullWidthTitle: {width: '100%'},
  back: {minWidth: 48, minHeight: 48, justifyContent: 'center'},
  backText: {fontFamily: 'DMSans', fontSize: 16},
  content: {width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 22, paddingBottom: 32},
  mainScroll: {flex: 1},
  menuBackdrop: {position: 'absolute', bottom: 0, left: 0, right: 0},
  addPopover: {position: 'absolute', end: 22, maxWidth: '90%', gap: 8},
  addButton: {minHeight: 48, minWidth: 48, maxWidth: '100%', marginStart: 'auto', paddingHorizontal: 16, paddingVertical: 8, justifyContent: 'center', alignItems: 'center', borderRadius: 12},
  addButtonLabel: {textAlign: 'center'},
  addButtonPressed: {opacity: 0.85},
  addMenu: {minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 8, borderWidth: 1},
  addLabel: {fontFamily: 'DMSans', fontSize: 16, fontWeight: '600'},
  section: {fontFamily: 'Newsreader', fontSize: 23, marginTop: 28, marginBottom: 8},
  row: {minHeight: 56, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth},
  rowTitle: {fontFamily: 'DMSans', fontSize: 18, fontWeight: '500'},
  description: {fontFamily: 'DMSans', fontSize: 14, lineHeight: 21, marginTop: 4},
  bar: {flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, paddingVertical: 6, gap: 4, borderTopWidth: StyleSheet.hairlineWidth},
  tab: {flexGrow: 1, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingVertical: 8, borderWidth: 2},
  tabText: {fontFamily: 'DMSans', fontSize: 13, fontWeight: '500', textAlign: 'center'},
  activeText: {fontWeight: '700'},
  signOut: {fontFamily: 'DMSans', fontSize: 16},
  pressed: {opacity: 0.65},
});
const themeStyles = [palette(false), palette(true)].map(p => ({
  text: {color: p.text},
  muted: {color: p.muted},
  rule: {borderColor: p.border},
  safe: {backgroundColor: p.background},
  error: {color: p.error},
  ripple: {color: p.ripple},
}));
