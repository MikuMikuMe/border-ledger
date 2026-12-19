import {pulseText} from '../components/ui/typography';
import {useMobileLanguage} from '../i18n/mobile-language';
import React from 'react';
import { ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/ui/text';
import { palette } from '../components/ui/palette';
import { statusBarStyle } from '@/features/auth/presentationPolicy';
import { AboutUpdates } from '../features/update/UpdateControls';
import NativePreferences from '../native/specs/NativePreferences';

export function AboutScreen({ dark = false }: { dark?: boolean }) {
  const {t:translateUi}=useMobileLanguage();

  const theme = palette(dark);
  const { versionName, versionCode } = NativePreferences.getConstants();
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['bottom', 'left', 'right']}>
      <StatusBar barStyle={statusBarStyle('about', dark)} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={{backgroundColor:theme.secondary,padding:20,gap:12}}>
        <Text accessibilityRole="header" style={[styles.brand, {color:theme.muted}]}>Border Ledger</Text>
        <Text style={[styles.title, { color: theme.text }]}>{translateUi("Version {value1} (build {value2})", {value1: String(versionName), value2: String(versionCode)})}</Text>
        </View>
        <AboutUpdates dark={dark} />
        <Text style={[styles.lead, { color: theme.muted }]}>{translateUi("A private workspace for understanding cross-border spending without turning every decision into a dashboard.")}</Text>
        <View style={[styles.rule, { backgroundColor: theme.border }]} />
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>{translateUi("Designed around consent")}</Text>
        <Text style={[styles.body, { color: theme.muted }]}>{translateUi("Browser sign-in, notification capture, bank connections, imports, and exports remain explicit actions. Financial data stays locked whenever the owner session is unavailable.")}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 34, paddingBottom: 48 },
  title: pulseText.page,
  brand: { ...pulseText.body, marginTop: 6 },
  lead: { ...pulseText.body, marginTop: 20 },
  rule: { height: 1, marginVertical: 30 },
  heading: { ...pulseText.section, marginTop: 18 },
  body: { ...pulseText.body, marginTop: 9 },
});
