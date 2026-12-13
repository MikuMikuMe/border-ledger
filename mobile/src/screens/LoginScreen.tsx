import {LanguagePicker} from '../i18n/LanguagePicker';
import {useMobileLanguage} from '../i18n/mobile-language';
import {systemMessage} from '../i18n/system-message';
import {useAccessibilityReturnFocus} from '../features/finance/accessibilityFocus';
import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThreadField } from '../components/threads/ThreadField';
import { LoginIcon } from '../components/threads/LoginIcon';
import { palette } from '../components/ui/palette';
import { initialAuthControls, presentationForSession, type SafeSessionSnapshot } from '../features/auth/authModel';
import type { DisplaySnapshot } from '../features/auth/SessionCoordinator';

type Colors = ReturnType<typeof palette>;
const entryColors = palette(true);
const APPEARANCES: DisplaySnapshot['appearanceMode'][] = ['System', 'Light', 'Dark'];
const ORIGINAL_ENTRANCE_EASING = Easing.bezier(0.16, 1, 0.3, 1);
type Props = {
  session: SafeSessionSnapshot; display: DisplaySnapshot; active: boolean;
  onSignIn(staySignedIn: boolean): Promise<void>;
  onAppearance(mode: DisplaySnapshot['appearanceMode']): Promise<void>; onAbout(): void;
};

function useLoginEntrance(reducedMotion: boolean) {
  const brandOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const brandOffset = useSharedValue(reducedMotion ? 0 : -8);
  const heroOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const heroOffset = useSharedValue(reducedMotion ? 0 : 16);
  const cardOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const cardOffset = useSharedValue(reducedMotion ? 0 : 24);
  const cardScale = useSharedValue(reducedMotion ? 1 : 0.985);

  useEffect(() => {
    const values = [brandOpacity, brandOffset, heroOpacity, heroOffset, cardOpacity, cardOffset, cardScale];
    if (reducedMotion) {
      brandOpacity.value = heroOpacity.value = cardOpacity.value = 1;
      brandOffset.value = heroOffset.value = cardOffset.value = 0;
      cardScale.value = 1;
    } else {
      brandOpacity.value = heroOpacity.value = cardOpacity.value = 0;
      brandOffset.value = -8;
      heroOffset.value = 16;
      cardOffset.value = 24;
      cardScale.value = 0.985;
      brandOpacity.value = withTiming(1, { duration: 450, easing: ORIGINAL_ENTRANCE_EASING });
      brandOffset.value = withTiming(0, { duration: 450, easing: ORIGINAL_ENTRANCE_EASING });
      heroOpacity.value = withDelay(80, withTiming(1, { duration: 600, easing: ORIGINAL_ENTRANCE_EASING }));
      heroOffset.value = withDelay(80, withTiming(0, { duration: 600, easing: ORIGINAL_ENTRANCE_EASING }));
      cardOpacity.value = withDelay(140, withTiming(1, { duration: 580, easing: ORIGINAL_ENTRANCE_EASING }));
      cardOffset.value = withDelay(140, withTiming(0, { duration: 580, easing: ORIGINAL_ENTRANCE_EASING }));
      cardScale.value = withDelay(140, withTiming(1, { duration: 580, easing: ORIGINAL_ENTRANCE_EASING }));
    }
    return () => values.forEach((value) => cancelAnimation(value));
  }, [reducedMotion, brandOpacity, brandOffset, heroOpacity, heroOffset, cardOpacity, cardOffset, cardScale]);

  return {
    brand: useAnimatedStyle(() => ({ opacity: brandOpacity.value, transform: [{ translateY: brandOffset.value }] })),
    hero: useAnimatedStyle(() => ({ opacity: heroOpacity.value, transform: [{ translateY: heroOffset.value }] })),
    card: useAnimatedStyle(() => ({ opacity: cardOpacity.value, transform: [{ translateY: cardOffset.value }, { scale: cardScale.value }] })),
  };
}

function SignInButton({ colors, busy, onPress }: { colors: Colors; busy: boolean; onPress(): void }) {
  const {t} = useMobileLanguage();
  return <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={t('Sign in securely')} accessibilityHint={t('Opens approval in your verified browser')} accessibilityState={{ disabled: busy, busy }} style={({ pressed }) => [styles.signInButton, {backgroundColor:colors.accent}, (pressed || busy) && styles.pressed]}>
    <LoginIcon name="fingerprint" size={24} color={colors.onAccent} />
    <Text style={[styles.signInText,{color:colors.onAccent}]}>{busy ? t('Preparing secure sign-in…') : t('Sign in securely')}</Text>
    <View style={styles.arrow}><LoginIcon name="arrow" size={24} color={colors.onAccent} /></View>
  </Pressable>;
}

function StaySignedIn({ colors, checked, onToggle }: { colors: Colors; checked: boolean; onToggle(): void }) {
  const {t} = useMobileLanguage();
  const boxColors = checked ? {borderColor:colors.accent,backgroundColor:colors.accent} : {borderColor:colors.inputBorder,backgroundColor:colors.surface};
  return <Pressable onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={t('Stay signed in for up to 30 days')} style={({ pressed }) => [styles.checkRow, pressed && styles.pressed]}>
    <View style={[styles.checkbox,boxColors]}>{checked ? <Text style={[styles.checkmark,{color:colors.onAccent}]}>✓</Text> : null}</View>
    <View style={styles.checkCopy}><Text style={[styles.checkTitle,{color:colors.text}]}>{t('Stay signed in')}</Text><Text style={[styles.checkBody,{color:colors.muted}]}>{t('Only on this device.')}</Text></View>
  </Pressable>;
}

function AuthCard({ colors, presentation, status, staySignedIn, onToggle, onSignIn }: { colors: Colors; presentation: ReturnType<typeof presentationForSession>; status: string; staySignedIn: boolean; onToggle(): void; onSignIn(): void }) {
  const {t} = useMobileLanguage();
  return <View style={[styles.card,{backgroundColor:colors.surface}]}>
    <Text style={[styles.browserNote,{color:colors.muted}]}>{t('Continue in your verified browser.')}</Text>
    <View style={styles.cardContent}>
      <SignInButton colors={colors} busy={presentation.busy} onPress={onSignIn} />
      {status ? <View style={[styles.status,{backgroundColor:colors.secondary}]} accessibilityLiveRegion="polite" accessibilityRole="alert"><Text style={[styles.statusText,{color:colors.text}]}>{status}</Text></View> : null}
      <StaySignedIn colors={colors} checked={staySignedIn} onToggle={onToggle} />
    </View>
    <View style={[styles.separator,{backgroundColor:colors.border}]} />
    <View style={styles.boundary}><LoginIcon name="shield" size={16} color={colors.accent} /><Text style={[styles.boundaryText,{color:colors.muted}]}>{t('Bank passwords never enter Border Ledger.')}</Text></View>
  </View>;
}

function LoginOptions({ colors, open, display, onClose, onAppearance, onAbout }: { colors: Colors; open: boolean; display: DisplaySnapshot; onClose(): void; onAppearance(mode: DisplaySnapshot['appearanceMode']): Promise<void>; onAbout(): void }) {
  const {t} = useMobileLanguage();
  return <Modal visible={open} transparent animationType={display.reducedMotion ? 'none' : 'fade'} onRequestClose={onClose}>
    <View style={[styles.modalBackdrop,{backgroundColor:colors.scrim}]}><Pressable accessibilityRole="button" accessibilityLabel={t('Dismiss login options')} onPress={onClose} style={StyleSheet.absoluteFill}/><View style={[styles.menu,{backgroundColor:colors.surface}]} accessibilityViewIsModal><ScrollView>
      <Text accessibilityRole="header" style={[styles.menuTitle,{color:colors.text}]}>{t('Appearance')}</Text>
      {APPEARANCES.map(mode => <Pressable key={mode} accessibilityRole="radio" accessibilityLabel={t('Appearance: {value1}', {value1:t(mode)})} accessibilityState={{ checked: display.appearanceMode === mode }} style={[styles.menuItem, display.appearanceMode === mode && {backgroundColor:colors.selected}]} onPress={async () => { onClose(); await onAppearance(mode); }}><Text style={[styles.menuItemText,{color:colors.text}]}>{t(mode)}</Text></Pressable>)}
      <Pressable accessibilityRole="button" accessibilityLabel={t('About')} style={styles.menuItem} onPress={() => { onClose(); onAbout(); }}><Text style={[styles.menuItemText,{color:colors.text}]}>{t('About')}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Close login options')} style={styles.menuItem} onPress={onClose}><Text style={[styles.menuItemText,{color:colors.text}]}>{t('Close')}</Text></Pressable>
    </ScrollView></View></View>
  </Modal>;
}

export function LoginScreen({ session, display, active, onSignIn, onAppearance, onAbout }: Props) {
  const {t} = useMobileLanguage();
  const [staySignedIn, setStaySignedIn] = useState<boolean>(initialAuthControls().staySignedIn);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsTrigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember:rememberOptions,suppress:suppressOptions}=useAccessibilityReturnFocus(optionsOpen);
  const [localStatus, setLocalStatus] = useState('');
  const presentation = presentationForSession(session);
  const status = systemMessage(t, localStatus || presentation.status);
  const entrance = useLoginEntrance(display.reducedMotion);
  const systemScheme = useColorScheme();
  const scheme = display.appearanceMode === 'System' ? systemScheme : display.appearanceMode.toLowerCase();
  const colors = palette(scheme === 'dark');
  const signIn = async () => {
    setLocalStatus('');
    try { await onSignIn(staySignedIn); }
    catch { setLocalStatus('Secure sign-in could not start. Check your connection and try again.'); }
  };
  return <View style={styles.screen}>
    <ThreadField active={active} reducedMotion={display.reducedMotion} />
    <SafeAreaView style={styles.safe} edges={['top','bottom','left','right']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
        <Animated.View style={[styles.brandRow, entrance.brand]}>
          <Text style={styles.brand}>Border Ledger</Text>
          <Pressable accessibilityRole="button" ref={optionsTrigger} accessibilityLabel={t('Login options')} accessibilityHint={t('Appearance and About')} onPress={()=>{rememberOptions(optionsTrigger);setOptionsOpen(true);}} style={({pressed})=>[styles.options,pressed&&styles.pressed]}><Text style={styles.optionsText}>•••</Text></Pressable>
        </Animated.View>
        <LanguagePicker dark entry/>
        <Animated.View style={[styles.hero,entrance.hero]}>
          <Text accessibilityRole="header" style={styles.heroTitle}>{t('See the flow.')}{`\n`}{t('Keep the perspective.')}</Text>
        </Animated.View>
        <Animated.View style={[styles.cardContainer,entrance.card]}>
          <AuthCard colors={colors} presentation={presentation} status={status} staySignedIn={staySignedIn} onToggle={()=>setStaySignedIn(value=>!value)} onSignIn={signIn}/>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
    <LoginOptions colors={colors} open={optionsOpen} display={display} onClose={()=>setOptionsOpen(false)} onAppearance={onAppearance} onAbout={()=>{suppressOptions();onAbout();}}/>
  </View>;
}

const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:entryColors.backdrop},safe:{flex:1},
  content:{flexGrow:1,width:'100%',maxWidth:480,alignSelf:'center',paddingHorizontal:15,paddingTop:5,paddingBottom:5},
  brandRow:{height:48,marginTop:-5,marginHorizontal:7,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  brand:{color:entryColors.text,fontFamily:'DMSans',fontWeight:'600',fontSize:14,lineHeight:20,includeFontPadding:false},
  options:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},optionsText:{color:entryColors.muted,fontSize:14,letterSpacing:2},
  hero:{marginHorizontal:8,marginTop:8},
  heroTitle:{fontFamily:'NewsreaderDisplay',fontWeight:'500',fontSize:38,lineHeight:42,letterSpacing:-.95,color:entryColors.text,includeFontPadding:false,textShadowColor:'rgba(0,0,0,.4)',textShadowOffset:{width:0,height:2},textShadowRadius:18},
  cardContainer:{marginTop:24},
  card:{borderRadius:16,paddingTop:16,gap:12},
  browserNote:{paddingHorizontal:16,fontFamily:'DMSans',fontSize:14,lineHeight:20},
  cardContent:{paddingHorizontal:16},
  signInButton:{minHeight:48,paddingHorizontal:14,paddingVertical:8,borderRadius:12,flexDirection:'row',alignItems:'center',gap:9},
  signInText:{flexShrink:1,fontFamily:'DMSans',fontWeight:'600',fontSize:16,lineHeight:22},
  arrow:{marginLeft:'auto'},
  checkRow:{minHeight:48,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:8},
  checkbox:{width:20,height:20,borderRadius:4,borderWidth:1,alignItems:'center',justifyContent:'center'},
  checkmark:{fontSize:14,lineHeight:16,includeFontPadding:false},
  checkCopy:{flex:1,flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',gap:5},
  checkTitle:{fontFamily:'DMSans',fontWeight:'600',fontSize:14,lineHeight:20},
  checkBody:{fontFamily:'DMSans',fontSize:14,lineHeight:20},
  separator:{height:StyleSheet.hairlineWidth},
  boundary:{minHeight:42,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:16,paddingBottom:12},
  boundaryText:{flex:1,fontFamily:'DMSans',fontSize:14,lineHeight:20},
  status:{marginTop:10,borderRadius:8,padding:10},
  statusText:{fontFamily:'DMSans',fontSize:14,lineHeight:20},
  pressed:{opacity:.7},
  modalBackdrop:{flex:1,alignItems:'center',justifyContent:'center',padding:24},
  menu:{width:'100%',maxWidth:340,maxHeight:'90%',borderRadius:16,padding:16},
  menuTitle:{fontFamily:'Newsreader',fontSize:26,lineHeight:32,marginBottom:8},
  menuItem:{minHeight:48,borderRadius:8,justifyContent:'center',paddingHorizontal:14,paddingVertical:10},
  menuItemText:{fontFamily:'DMSans',fontWeight:'500',fontSize:16},
});
