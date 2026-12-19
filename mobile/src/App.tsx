import {MobileLanguageProvider, useMobileLanguage} from './i18n/mobile-language';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StatusBar, Text, useColorScheme } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer, useTheme, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Uniwind } from 'uniwind';
import NativeSession, { type SessionSnapshot } from './native/specs/NativeSession';
import NativePreferences, { type Display } from './native/specs/NativePreferences';
import { SessionCoordinator, type DisplaySnapshot, type MobileAppSnapshot, type PreferencesPort, type SessionPort } from './features/auth/SessionCoordinator';
import { presentationForSession, type SafeSessionSnapshot } from './features/auth/authModel';
import { ReducedMotionContext, statusBarStyle, watchSystemReducedMotion } from './features/auth/presentationPolicy';
import { LoginScreen } from './screens/LoginScreen';
import { AboutScreen } from './screens/AboutScreen';
import { AppShellScreen } from './screens/AppShellScreen';
import { palette } from './components/ui/palette';
import { AppUpdateCenter } from './features/update/AppUpdateCenter';

type RootStackParamList = { Login: undefined; Shell: undefined; About: undefined };
const Stack = createNativeStackNavigator<RootStackParamList>();
const uniwindTheme = { System: 'system', Light: 'light', Dark: 'dark' } as const;

const SESSION_STATES = new Set<SafeSessionSnapshot['state']>([
  'restoring', 'signing_in', 'awaiting_browser', 'exchanging', 'refreshing', 'signing_out',
  'signed_in', 'signed_out', 'expired', 'callback_rejected', 'storage_failure',
]);

function safeSession(value: SessionSnapshot): SafeSessionSnapshot {
  return {
    state: SESSION_STATES.has(value.state as SafeSessionSnapshot['state'])
      ? value.state as SafeSessionSnapshot['state']
      : 'storage_failure',
    userId: value.userId,
    ledgerId: value.ledgerId,
    sessionEpoch: value.sessionEpoch,
    expiresAt: value.expiresAt,
    pendingDestination: value.pendingDestination,
    reason: value.reason,
    pendingRevocations: value.pendingRevocations,
    environment: value.environment,
  };
}

function safeDisplay(value: Display): DisplaySnapshot {
  const appearanceMode = value.appearanceMode === 'Light' || value.appearanceMode === 'Dark'
    ? value.appearanceMode
    : 'System';
  return { appearanceMode, filter: value.filter, reducedMotion: value.reducedMotion };
}

const sessionPort: SessionPort = {
  getSnapshot: async () => safeSession(await NativeSession.getSnapshot()),
  refreshOnResume: async () => safeSession(await NativeSession.refreshOnResume()),
  beginLogin: async (staySignedIn, destination) => safeSession(await NativeSession.beginLogin({ staySignedIn, pendingDestination: destination })),
  signOut: async () => safeSession(await NativeSession.signOut()),
  consumePendingDestination: () => NativeSession.consumePendingDestination(),
  onStateChanged: (listener) => NativeSession.onStateChanged((value) => listener(safeSession(value))),
};

const preferencesPort: PreferencesPort = {
  getSnapshot: async () => safeDisplay(await NativePreferences.getSnapshot()),
  updateDisplay: async (value) => safeDisplay(await NativePreferences.updateDisplay(value)),
  onChanged: (listener) => NativePreferences.onChanged((value) => listener(safeDisplay(value))),
};

function themedNavigation(dark: boolean): Theme {
  const base = dark ? DarkTheme : DefaultTheme;
  const colors = palette(dark);
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
    },
  };
}

function usesDarkTheme(appearance: DisplaySnapshot['appearanceMode'], systemDark: boolean) {
  return appearance === 'Dark' || (appearance === 'System' && systemDark);
}

type RootScreenProps = {
  snapshot: MobileAppSnapshot;
  dark: boolean;
  active: boolean;
  systemReducedMotion: boolean;
  onSignIn(staySignedIn: boolean): Promise<void>;
  onAppearance(mode: DisplaySnapshot['appearanceMode']): Promise<void>;
  onSignOut(): Promise<void>;
};

function AboutTitle() {
  const {t} = useMobileLanguage();
  return <Text style={{color:useTheme().colors.text,fontFamily:'Manrope-700',fontSize:20}}>{t('About')}</Text>;
}

function renderLoginScreens({ snapshot, dark, active, systemReducedMotion, onSignIn, onAppearance }: RootScreenProps) {
  return (
    <>
      <Stack.Screen name="Login" options={{ headerShown: false }}>
        {({ navigation }) => (
          <LoginScreen
            session={snapshot.session}
            display={{ ...snapshot.display, reducedMotion: snapshot.display.reducedMotion || systemReducedMotion }}
            active={active}
            onSignIn={onSignIn}
            onAppearance={onAppearance}
            onAbout={() => navigation.navigate('About')}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="About" options={{ headerTitle: AboutTitle }}>{() => <AboutScreen dark={dark} />}</Stack.Screen>
    </>
  );
}

function renderShellScreens({ snapshot, dark, onSignOut }: RootScreenProps) {
  return (
    <>
      <Stack.Screen name="Shell" options={{ headerShown: false }}>
        {({ navigation }) => (
          <AppShellScreen
            dark={dark}
            initialDestination={snapshot.destination}
            identity={snapshot.session.userId && snapshot.session.ledgerId
              ? {userId: snapshot.session.userId, ledgerId: snapshot.session.ledgerId} : null}
            onAbout={() => navigation.navigate('About')}
            onSignOut={onSignOut}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="About" options={{ headerTitle: AboutTitle }}>{() => <AboutScreen dark={dark} />}</Stack.Screen>
    </>
  );
}

function renderRootScreens(props: RootScreenProps & { route: MobileAppSnapshot['route'] }) {
  if (props.route === 'login') return renderLoginScreens(props);
  return renderShellScreens(props);
}

function useMobileSession() {
  const coordinator = useMemo(() => new SessionCoordinator(sessionPort, preferencesPort), []);
  const [snapshot, setSnapshot] = useState<MobileAppSnapshot>(coordinator.current());
  const [active, setActive] = useState(AppState.currentState === 'active');
  const previousState = useRef(AppState.currentState);

  useEffect(() => {
    const subscription = coordinator.listen(setSnapshot);
    void coordinator.start();
    const appState = AppState.addEventListener('change', (next) => {
      const wasActive = previousState.current === 'active';
      previousState.current = next;
      setActive(next === 'active');
      if (!wasActive && next === 'active') void coordinator.resume();
    });
    return () => { appState.remove(); subscription.remove(); coordinator.dispose(); };
  }, [coordinator]);

  return { coordinator, snapshot, active };
}

function languageSession({ route, session }: MobileAppSnapshot, active: boolean) {
  return {
    epoch: route === 'shell' ? session.sessionEpoch ?? null : null,
    active: active && session.state !== 'refreshing',
  };
}

function MobileRoot() {
  const { coordinator, snapshot, active } = useMobileSession();
  const [systemReducedMotion, setSystemReducedMotion] = useState(true);
  const [about, setAbout] = useState(false);
  const systemScheme = useColorScheme();

  useEffect(() => {
    const motion = watchSystemReducedMotion(AccessibilityInfo, setSystemReducedMotion);
    return () => motion.remove();
  }, []);

  useEffect(() => {
    const theme = uniwindTheme[snapshot.display.appearanceMode];
    Uniwind.setTheme(theme);
  }, [snapshot.display.appearanceMode]);

  if (!snapshot.displayReady) return null;
  const route = snapshot.route;
  const dark = usesDarkTheme(snapshot.display.appearanceMode, systemScheme === 'dark');
  const navTheme = themedNavigation(dark);
  const sensitive = presentationForSession(snapshot.session).busy || snapshot.session.state === 'awaiting_browser';

  return (
    <>
      <StatusBar barStyle={statusBarStyle(route, dark)} />
      <MobileLanguageProvider bridge={NativePreferences} {...languageSession(snapshot, active)}>
        <ReducedMotionContext.Provider value={snapshot.display.reducedMotion || systemReducedMotion}>
          <AppUpdateCenter dark={dark} active={active} sensitive={sensitive} about={about}>
            <NavigationContainer theme={navTheme} onStateChange={state => setAbout(state?.routes[state.index]?.name === 'About')}>
              <Stack.Navigator
                key={JSON.stringify([route, snapshot.session.sessionEpoch, snapshot.session.userId, snapshot.session.ledgerId])}
                screenOptions={{
                  headerShadowVisible: false,
                  headerStyle: { backgroundColor: navTheme.colors.background },
                  headerTintColor: navTheme.colors.text,
                  headerTitleStyle: { fontFamily: 'Manrope-700' },
                }}
              >
                {renderRootScreens({
                  route,
                  snapshot,
                  dark,
                  active,
                  systemReducedMotion,
                  onSignIn: (staySignedIn) => coordinator.beginLogin(staySignedIn),
                  onAppearance: (mode) => coordinator.setAppearance(mode),
                  onSignOut: () => coordinator.signOut(),
                })}
              </Stack.Navigator>
            </NavigationContainer>
          </AppUpdateCenter>
        </ReducedMotionContext.Provider>
      </MobileLanguageProvider>
    </>
  );
}

export default function App() {
  if(__DEV__){
    const {BudgetFixtureHost}=require('./dev/BudgetFixtureHost') as typeof import('./dev/BudgetFixtureHost');
    const {ShellFixtureHost}=require('./dev/ShellFixtureHost') as typeof import('./dev/ShellFixtureHost');
    const {LoginFixtureHost}=require('./dev/LoginFixtureHost') as typeof import('./dev/LoginFixtureHost');
    const {FinanceFixtureHost}=require('./dev/FinanceFixtureHost') as typeof import('./dev/FinanceFixtureHost');
    const {DetailsFixtureHost}=require('./dev/DetailsFixtureHost') as typeof import('./dev/DetailsFixtureHost');
    const {ToolsFixtureHost}=require('./dev/ToolsFixtureHost') as typeof import('./dev/ToolsFixtureHost');
    const {WealthFixtureHost}=require('./dev/WealthFixtureHost') as typeof import('./dev/WealthFixtureHost');
    return <SafeAreaProvider><BudgetFixtureHost><WealthFixtureHost><ShellFixtureHost><LoginFixtureHost><ToolsFixtureHost><DetailsFixtureHost><FinanceFixtureHost><MobileRoot /></FinanceFixtureHost></DetailsFixtureHost></ToolsFixtureHost></LoginFixtureHost></ShellFixtureHost></WealthFixtureHost></BudgetFixtureHost></SafeAreaProvider>;
  }
  return <SafeAreaProvider><MobileRoot /></SafeAreaProvider>;
}
