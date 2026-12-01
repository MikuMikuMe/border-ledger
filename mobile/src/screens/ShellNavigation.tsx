import React, {useCallback, useEffect, useRef, useState} from 'react';
import {BackHandler, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {focusAccessibility, useAccessibilityReturnFocus, type FocusTarget} from '../features/finance/accessibilityFocus';
import type {AddRequest} from '../features/finance/ManualTransactions';

import type {ShellDestination} from '@/features/auth/authModel';

export type Page = ShellDestination | 'more' | 'devices' | 'files' | 'budget' | 'wealth' | 'analysis' | 'categories';
const titles: Record<Page, string> = {
  analysis: 'AI analysis', budget: 'Budget', overview: 'Overview', activity: 'Activity', review: 'Review', more: 'More',
  accounts: 'Accounts', recurring: 'Recurring', settings: 'Settings', categories: 'Categories',
  capture: 'Notification capture', devices: 'Connected devices', files: 'Import and export', wealth: 'Wealth',
};
const primary: Page[] = ['overview', 'activity', 'review', 'more'];
const ledgerLinks: Page[] = ['analysis', 'budget', 'accounts', 'recurring', 'wealth'];
const organizationLinks: Page[] = ['categories'];
const settingsLinks: Page[] = ['capture', 'devices'];
const descriptions: Partial<Record<Page, string>> = {
  analysis: 'Spending patterns', budget: 'Category plans', accounts: 'Balances and bank connections', recurring: 'Upcoming payments',
  files: 'Statements and backups', settings: 'Appearance and reporting',
  capture: 'Automatic capture setup', devices: 'Ledger access', wealth: 'Assets and net worth',
};
export function initialPath(destination: Page): Page[] {
  return primary.includes(destination) ? [destination] : ['more', destination];
}
export function backPath(path: Page[]): Page[] {
  return path.length > 1 ? path.slice(0, -1) : ['overview'];
}
function NavigationRow({page, dark, onOpen}: {page: Page; dark: boolean; onOpen(page: Page): void}) {
  return <Pressable accessibilityRole="button" onPress={() => onOpen(page)} style={({pressed}) => [styles.row, themeStyles[Number(dark)].rule, pressed && styles.pressed]}>
    <Text style={[styles.rowTitle, themeStyles[Number(dark)].text]}>{titles[page]}</Text>
    {descriptions[page] ? <Text style={[styles.description, themeStyles[Number(dark)].muted]}>{descriptions[page]}</Text> : null}
  </Pressable>;
}
function BottomItem({page, active, dark, onSelect}: {page: Page; active: boolean; dark: boolean; onSelect(page: Page): void}) {
  const selectedStyle = dark ? styles.darkActive : styles.activeTab;
  const textStyle = dark ? styles.darkText : styles.activeText;
  return <Pressable accessibilityRole="tab" accessibilityState={{selected: active}} onPress={() => onSelect(page)} style={({pressed}) => [styles.tab, active && selectedStyle, pressed && styles.pressed]}>
    <Text style={[styles.tabText, themeStyles[Number(dark)].muted, active && textStyle]}>{titles[page]}</Text>
  </Pressable>;
}
function BottomBar({selected, dark, onSelect, hidden}: {selected: Page; dark: boolean; onSelect(page: Page): void; hidden: boolean}) {
  const active = primary.includes(selected) ? selected : 'more';
  return <View accessibilityRole="tablist" importantForAccessibility={hidden ? "no-hide-descendants" : "auto"} style={[styles.bar, themeStyles[Number(dark)].rule, dark && styles.darkBar]}>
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
  return <>
    <NavigationRow page="files" dark={dark} onOpen={onOpen}/>
    <NavigationRow page="settings" dark={dark} onOpen={onOpen}/>
    <Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>Your ledger</Text>
    {ledgerLinks.map(page => <NavigationRow key={page} page={page} dark={dark} onOpen={onOpen}/>)}
    <Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>App and account</Text>
    <Pressable accessibilityRole="button" onPress={onAbout} android_ripple={themeStyles[Number(dark)].ripple} style={styles.row}><Text style={[styles.rowTitle, themeStyles[Number(dark)].text]}>About Border Ledger</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{disabled: busy}} disabled={busy} onPress={onSignOut} android_ripple={themeStyles[Number(dark)].ripple} style={styles.row}><Text style={[styles.signOut, themeStyles[Number(dark)].error]}>{busy ? 'Signing out…' : 'Sign out'}</Text></Pressable>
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
function SettingsLinks({dark, onOpen}: {dark: boolean; onOpen(page: Page): void}) {
  return <><Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>Ledger organization</Text>{organizationLinks.map(page => <NavigationRow key={page} page={page} dark={dark} onOpen={onOpen}/>)}<Text accessibilityRole="header" style={[styles.section, themeStyles[Number(dark)].muted]}>Capture and access</Text>{settingsLinks.map(page => <NavigationRow key={page} page={page} dark={dark} onOpen={onOpen}/>)}</>;
}
const addChoices = [['manual', 'Enter manually'], ['scan', 'Scan receipt']] as const;
type AddChoice = AddRequest['mode'];
function QuickAddMenu({dark, onChoose}: {dark: boolean; onChoose(mode: AddChoice): void}) {
  const firstOption = useRef<React.ComponentRef<typeof View>>(null);
  useEffect(() => {
    const timer = setTimeout(() => focusAccessibility(firstOption), 0);
    return () => clearTimeout(timer);
  }, []);
  return <>{addChoices.map(([mode, label]) => <Pressable key={mode} ref={mode === 'manual' ? firstOption : undefined} accessibilityRole="button" accessibilityLabel={label} onPress={() => onChoose(mode)} style={({pressed}) => [styles.addMenu, dark && styles.addMenuDark, pressed && styles.pressed]}>
    <Text style={[styles.addLabel, dark && styles.addLabelDark]}>{label}</Text>
  </Pressable>)}</>;
}
function QuickAdd({dark, open, onToggle, onChoose}: {dark: boolean; open: boolean; onToggle(): void; onChoose(mode: AddChoice, ref: FocusTarget): void}) {
  const trigger = useRef<React.ComponentRef<typeof View>>(null);
  const {remember, suppress} = useAccessibilityReturnFocus(open);
  const choose = (mode: AddChoice) => { suppress(); onChoose(mode, trigger); };
  return <View style={styles.quickAdd}>
    {open ? <QuickAddMenu dark={dark} onChoose={choose}/> : null}
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel="Add transaction options" accessibilityState={{expanded: open}} onPress={()=>{if(!open)remember(trigger);onToggle();}} style={({pressed}) => [styles.addButton, dark && styles.addButtonDark, pressed && styles.pressed]}><Text style={[styles.addLabel, styles.addButtonLabel, dark && styles.addButtonLabelDark]}>+ Add</Text></Pressable>
  </View>;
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
export function ShellNavigation({dark, initialDestination, isFocused = true, onAbout, onSignOut, renderPage}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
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
    try { await onSignOut(); } catch { setStatus('Sign-out could not finish. Please try again.'); }
    finally { setBusy(false); }
  };
  const backgroundAccessibility = menuOpen ? "no-hide-descendants" : "auto";
  return <SafeAreaView style={[styles.safe, themeStyles[Number(dark)].safe]} edges={['top', 'bottom', 'left', 'right']}>
    <View importantForAccessibility={backgroundAccessibility} style={styles.header}>
      {canGoBack ? <Pressable accessibilityRole="button" accessibilityLabel={`Back to ${titles[path[path.length - 2]]}`} onPress={() => setPath(backPath(path))} android_ripple={themeStyles[Number(dark)].ripple} style={styles.back}><Text style={[styles.backText, themeStyles[Number(dark)].text]}>Back</Text></Pressable> : null}
      <Text accessibilityRole="header" style={[styles.title, themeStyles[Number(dark)].text]}>{titles[selected]}</Text>
    </View>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" importantForAccessibility={backgroundAccessibility} style={styles.mainScroll} contentContainerStyle={styles.content}>
      {selected === 'more' ? <MorePage dark={dark} onOpen={open} onAbout={onAbout} onSignOut={() => {void signOut();}} busy={busy} status={status}/> : renderPage(selected, open, addRequest, scrollToTop)}
      {selected === 'settings' ? <SettingsLinks dark={dark} onOpen={open}/> : null}

    </ScrollView>
    {menuOpen ? <Pressable accessible={false} importantForAccessibility="no" accessibilityLabel="Dismiss add menu" onPress={closeMenu} style={styles.menuBackdrop}/> : null}
    {selected === 'activity' ? <QuickAdd dark={dark} open={menuOpen} onToggle={() => setMenuOpen(value => !value)} onChoose={chooseAdd}/> : null}
    <BottomBar selected={selected} dark={dark} hidden={menuOpen} onSelect={page => setPath([page])}/>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: '#F3EFE6'}, darkSafe: {backgroundColor: '#101715'},
  header: {paddingHorizontal: 22, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 16},
  title: {flex: 1, fontFamily: 'Newsreader', fontSize: 30, lineHeight: 36, color: '#18201F'},
  back: {minWidth: 48, minHeight: 48, justifyContent: 'center'},
  backText: {fontFamily: 'DMSans', fontSize: 16, color: '#1B6B5B'},
  content: {width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 22, paddingBottom: 32},
  mainScroll: {flex: 1},
  menuBackdrop: {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0},
  quickAdd: {paddingHorizontal: 22, paddingTop: 8, paddingBottom: 12, alignItems: 'flex-end', gap: 8},
  addButton: {minHeight: 48, minWidth: 92, paddingHorizontal: 18, justifyContent: 'center', alignItems: 'center', borderRadius: 12, backgroundColor: '#1B6B5B'},
  addButtonDark: {backgroundColor: '#83C9B1'},
  addMenu: {minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: '#D2CCC0', backgroundColor: '#FBF9F4'},
  addMenuDark: {backgroundColor: '#1D2925', borderColor: '#43534B'},
  addLabel: {fontFamily: 'DMSans', fontSize: 16, fontWeight: '600', color: '#174B37'},
  addLabelDark: {color: '#EEF1E8'},
  addButtonLabel: {color: '#FFFFFF'}, addButtonLabelDark: {color: '#102820'},
  section: {fontFamily: 'DMSans', fontSize: 14, fontWeight: '600', color: '#68706D', marginTop: 28, marginBottom: 8},
  row: {minHeight: 56, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#D2CCC0'},
  rowTitle: {fontFamily: 'DMSans', fontSize: 18, color: '#18201F', fontWeight: '500'},
  description: {fontFamily: 'DMSans', fontSize: 14, lineHeight: 21, color: '#68706D', marginTop: 4},
  bar: {flexDirection: 'row', padding: 8, gap: 4, borderTopWidth: 1, borderColor: '#D2CCC0', backgroundColor: '#FBF9F4'},
  tab: {flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingVertical: 10},
  tabText: {fontFamily: 'DMSans', fontSize: 13, fontWeight: '500', color: '#4F5C56'},
  activeTab: {backgroundColor: '#DEE7DE'}, activeText: {color: '#174B37', fontWeight: '700'},
  signOut: {fontFamily: 'DMSans', fontSize: 16, color: '#A83F3F'}, pressed: {opacity: 0.65},
  darkText: {color: '#EEF1E8'}, darkMuted: {color: '#B1BDB5'}, darkRule: {borderColor: '#43534B'},
  darkBar: {backgroundColor: '#17221D'},
  darkActive: {backgroundColor: '#244C3D'}, darkError: {color: '#FFB4AB'},
});
const themeStyles = [
  {text: undefined, muted: undefined, rule: undefined, safe: undefined, error: undefined, ripple: {color: '#1B6B5B33'}},
  {text: styles.darkText, muted: styles.darkMuted, rule: styles.darkRule, safe: styles.darkSafe, error: styles.darkError, ripple: {color: '#FFFFFF33'}},
];
