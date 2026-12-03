import React, { createContext, useContext, useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { Copy } from '../../components/ui/FinanceCopy';
import { palette } from '../../components/ui/palette';
import { Action } from '../finance/FinanceViews';
import type { useAppUpdate, UpdateCommand } from './useAppUpdate';

type UpdateFlow = ReturnType<typeof useAppUpdate>;
type UpdateAction = { label: string; command: UpdateCommand; primary?: boolean };

export const AppUpdateContext = createContext<UpdateFlow | null>(null);

const check: UpdateAction = { command: 'check', label: 'Check for updates' };
const checkAgain: UpdateAction = { command: 'check', label: 'Retry update check' };
const download: UpdateAction = { command: 'download', label: 'Download update', primary: true };
const install: UpdateAction = { command: 'install', label: 'Open installer', primary: true };
const later: UpdateAction = { command: 'later', label: 'Later' };
const cancel: UpdateAction = { command: 'cancel', label: 'Cancel download' };
const settings: UpdateAction = { command: 'openSettings', label: 'Open Android settings', primary: true };

const releasePhases: Record<string, { title: string; description?: string; actions: readonly UpdateAction[] }> = {
  available: { title: 'Update available', actions: [download, later] },
  downloading: { title: 'Downloading update', actions: [cancel] },
  ready: { title: 'Update ready', description: 'Open the Android installer and confirm the update.', actions: [install] },
  permission: { title: 'Installation permission', description: 'Allow installs from Border Ledger in Android settings, then return here.', actions: [settings] },
  installing: { title: 'Installing update', description: 'Confirm the update in Android.', actions: [] },
  error: { title: 'Update interrupted', description: 'Could not download the update. Check your connection and try again.', actions: [{ ...download, label: 'Retry download' }] },
};

export function releasePresentation(update: UpdateFlow) {
  return update.versionCode && update.snapshot ? releasePhases[update.snapshot.phase] : undefined;
}

function DownloadProgress({ dark, downloaded, total }: { dark: boolean; downloaded: number; total: number }) {
  const p = palette(dark);
  const percent = total > 0 ? Math.floor(Math.min(Math.max(downloaded, 0) / total, 1) * 100) : 0;
  const milestone = Math.floor(percent / 25) * 25;

  useEffect(() => {
    if (milestone > 0) AccessibilityInfo.announceForAccessibility(`Update download ${milestone}% complete`);
  }, [milestone]);

  const bytes = `${downloaded.toLocaleString()} of ${total.toLocaleString()} bytes`;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={`Update download, ${bytes}`} accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.progress}>
      <View style={[styles.track, { backgroundColor: p.chartTrack }]}>
        <View style={[styles.fill, { backgroundColor: p.accent, width: `${percent}%` }]} />
      </View>
      <Copy dark={dark} muted>{`${bytes} · ${percent}%`}</Copy>
    </View>
  );
}

function checkResult(update: UpdateFlow) {
  const { failure, working, snapshot, manualCheck } = update;
  if (failure) return { state: 'failed', message: failure };
  if (working === 'check' || snapshot?.phase === 'checking') return { state: 'checking', message: 'Checking for updates…' };
  const result = manualCheck ? snapshot : null;
  switch (result?.phase) {
    case 'error': return { state: 'failed', message: result.message };
    case 'current': return { state: 'current', message: 'Border Ledger is up to date.' };
    default: return { state: 'idle', message: '' };
  }
}

function UpdateMessage({ dark, message, error }: { dark: boolean; message?: string; error: boolean }) {
  return message ? <View accessibilityLiveRegion="polite"><Copy dark={dark} error={error}>{message}</Copy></View> : null;
}

function CheckStatus({ dark, update }: { dark: boolean; update: UpdateFlow }) {
  const result = checkResult(update);
  const failed = result.state === 'failed';
  return <>
    <UpdateMessage dark={dark} message={result.message} error={failed} />
    <UpdateButtons dark={dark} update={update} actions={[failed ? checkAgain : check]} disabled={result.state === 'checking'} />
  </>;
}

function UpdateButtons({ dark, update, actions, disabled = false }: { dark: boolean; update: UpdateFlow; actions: readonly UpdateAction[]; disabled?: boolean }) {
  return actions.map(action => (
    <Action key={action.command} dark={dark} label={action.label} variant={action.primary ? 'primary' : undefined}
      disabled={disabled || update.working !== null} onPress={() => { void update.run(action.command); }} />
  ));
}

export function UpdateRelease({ dark, update, inline = false }: { dark: boolean; update: UpdateFlow; inline?: boolean }) {
  const release = releasePresentation(update);
  const snapshot = update.snapshot;
  if (!release || !snapshot) return null;
  const message = update.failure || snapshot.message || release.description;
  return <>
    {inline ? <Copy dark={dark}>{release.title}</Copy> : null}
    <Copy dark={dark}>{`Version ${snapshot.versionName}`}</Copy>
    <UpdateDownloadInfo dark={dark} snapshot={snapshot} />
    <UpdateMessage dark={dark} message={message} error={snapshot.phase === 'error' || Boolean(update.failure)} />
    <UpdateButtons dark={dark} update={update} actions={release.actions} />
  </>;
}

function UpdateDownloadInfo({ dark, snapshot }: { dark: boolean; snapshot: NonNullable<UpdateFlow['snapshot']> }) {
  if (snapshot.phase === 'downloading') return <DownloadProgress dark={dark} downloaded={snapshot.downloadedBytes} total={snapshot.totalBytes} />;
  if (snapshot.phase !== 'available') return null;
  const size = (snapshot.totalBytes / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 1 });
  return <Copy dark={dark} muted>{`${size} MB download. Android will ask you to confirm installation.`}</Copy>;
}

export function AboutUpdates({ dark }: { dark: boolean }) {
  const update = useContext(AppUpdateContext);
  if (!update?.snapshot || update.snapshot.phase === 'disabled') return null;
  return (
    <View style={styles.about}>
      <Copy dark={dark} heading>App updates</Copy>
      {releasePresentation(update) ? <UpdateRelease dark={dark} update={update} inline /> : <CheckStatus dark={dark} update={update} />}
    </View>
  );
}

const styles = StyleSheet.create({
  about: { gap: 8, marginTop: 18 },
  progress: { gap: 8, marginVertical: 4 },
  track: { borderRadius: 3, height: 6, overflow: 'hidden' },
  fill: { height: '100%' },
});
