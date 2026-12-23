import React, {createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Alert, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, type ScrollViewProps} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {palette} from './palette';

type Reload = () => Promise<unknown> | void;
type Register = (reload: Reload) => () => void;
const Registration = createContext<Register | null>(null);
const Footer = createContext<((content: React.ReactNode) => void) | null>(null);

// Keeps one control under the scrolling page and above the keyboard.
export function useRouteFooter(content: React.ReactNode) {
  const show = useContext(Footer);
  useLayoutEffect(() => {show?.(content);}, [show, content]);
  useLayoutEffect(() => () => show?.(null), [show]);
  return Boolean(show);
}

export function useRouteRefresh(reload?: Reload) {
  const register = useContext(Registration);
  const latest = useRef(reload);
  useLayoutEffect(() => {latest.current = reload;}, [reload]);
  const enabled = Boolean(reload);
  useEffect(() => {
    if (enabled && register) return register(() => latest.current?.());
  }, [register, enabled]);
  return Boolean(register) && enabled;
}

function useRegisteredReads() {
  const reads = useRef(new Set<Reload>());
  const [available, setAvailable] = useState(false);
  const register = useCallback<Register>(read => {
    reads.current.add(read);
    setAvailable(true);
    return () => {
      reads.current.delete(read);
      setAvailable(reads.current.size > 0);
    };
  }, []);
  return {reads, register, available};
}

export function RefreshMenu({dark, refresh}: {dark: boolean; refresh(): void}) {
  const {t} = useMobileLanguage();
  const colors = palette(dark);
  const open = () => Alert.alert(t('More options'), undefined, [
    {text: t('Cancel'), style: 'cancel'},
    {text: t('Refresh'), onPress: refresh},
  ], {cancelable: true});
  return <Pressable accessibilityRole="button" accessibilityLabel={t('More options')} onPress={open}
    android_ripple={{color: colors.ripple}} style={styles.menu}>
    <Text style={[styles.dots, {color: colors.text}]}>⋮</Text>
  </Pressable>;
}

type Props = React.PropsWithChildren<{
  dark: boolean;
  scrollRef: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  contentStyle: ScrollViewProps['contentContainerStyle'];
  header(actions: React.ReactNode): React.ReactNode;
}>;
export const RouteScroll = createContext<Props['scrollRef'] | null>(null);

export function RouteRefreshFrame({dark, scrollRef, contentStyle, header, children}: Props) {
  const {t} = useMobileLanguage();
  const {reads, register, available} = useRegisteredReads();
  // The page starts below the status bar, but the keyboard reports its place on the whole screen.
  const {top} = useSafeAreaInsets();
  const busy = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [footer, setFooter] = useState<React.ReactNode>(null);
  const reload = async () => {
    if (!available || busy.current) return;
    busy.current = true;
    setRefreshing(true);
    setFailed(false);
    try {
      const active = [...reads.current];
      const results = await Promise.allSettled(active.map(read => Promise.resolve().then(read)));
      setFailed(results.some((result, index) => result.status === 'rejected' && reads.current.has(active[index])));
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  };
  return <Registration.Provider value={register}><KeyboardAvoidingView behavior="padding" enabled={Boolean(footer)} keyboardVerticalOffset={top} style={styles.frame}>
    {header(available ? <RefreshMenu dark={dark} refresh={reload}/> : null)}
    <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={contentStyle}
      // Android changes its native parent when refreshControl is added or removed. Keep registered children mounted.
      refreshControl={<RefreshControl enabled={available} refreshing={refreshing} onRefresh={reload}/>}>
      {failed && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{color: palette(dark).error}}>{t('Refresh failed. Try again.')}</Text>}
      <Footer.Provider value={setFooter}><RouteScroll.Provider value={scrollRef}>{children}</RouteScroll.Provider></Footer.Provider>
    </ScrollView>
    {footer}
  </KeyboardAvoidingView></Registration.Provider>;
}
const styles = StyleSheet.create({
  frame: {flex: 1},
  menu: {minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center'},
  dots: {fontSize: 24, fontWeight: '600'},
});
