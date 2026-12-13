import React, {useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {localeTags, selfNames} from '../../../shared/i18n';
import {DetailModal} from '../components/ui/DetailModal';
import {palette} from '../components/ui/palette';
import {useAccessibilityReturnFocus} from '../features/finance/accessibilityFocus';
import {useMobileLanguage} from './mobile-language';

function Globe({color}: {color:string}) {
  return <View importantForAccessibility="no-hide-descendants" style={[styles.globe, {borderColor:color}]}>
    <View style={[styles.meridian, {borderColor:color}]}/>
    <View style={[styles.equator, {backgroundColor:color}]}/>
  </View>;
}

function SyncStatus({dark}: {dark:boolean}) {
  const {sync, status, language, t} = useMobileLanguage();
  if (!sync || status === 'idle') return null;
  const colors = palette(dark);
  const action = (label:string, onPress:()=>void) =>
    <Pressable accessibilityRole="button" onPress={onPress} android_ripple={{color:colors.ripple}} style={styles.row}>
      <Text style={[styles.label, {color:colors.accent}]}>{label}</Text>
    </Pressable>;
  return <View>
    <Text accessibilityLiveRegion="polite" style={[styles.copy, {color:colors.muted}]}>
      {status === 'pending' ? t('Waiting to sync') : status === 'conflict' ? t('Account language changed') : t('Couldn’t sync language')}
    </Text>
    {status === 'conflict' && <>
      {action(t('Use account language'), () => sync.useAccountLanguage())}
      {action(t('Keep my choice'), () => sync.keepMyChoice())}
    </>}
    {status === 'error' && action(t('Retry'), () => sync.getSnapshot().userId ? sync.refresh() : sync.select(language))}
  </View>;
}

export function LanguagePicker({dark, entry=false}: {dark:boolean; entry?:boolean}) {
  const {language, t, sync} = useMobileLanguage();
  const [open, setOpen] = useState(false);
  const trigger = useRef<React.ComponentRef<typeof View>>(null);
  const {remember} = useAccessibilityReturnFocus(open);
  const p = palette(dark);
  const current = selfNames[language];
  const close = () => setOpen(false);
  return <View style={entry ? styles.entry : styles.setting}>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={t('Language: {language}', {language:current})}
      accessibilityState={{expanded:open}} onPress={() => {remember(trigger); setOpen(true);}}
      android_ripple={{color:p.ripple}} style={styles.row}>
      <Globe color={p.text}/>
      {!entry && <Text style={[styles.label, {color:p.text}]}>{t('Language')}</Text>}
      <Text accessibilityLanguage={language} style={[styles.copy, {color:entry ? p.text : p.muted}]}>{current}</Text>
      {!entry && <View style={[styles.chevron, {borderColor:p.muted}]}/>}
    </Pressable>
    <SyncStatus dark={dark}/>
    {open && <DetailModal dark={dark} title={t('Choose language')} sheet compactClose dismissOutside onClose={close}>
      <View accessibilityRole="radiogroup">
        {localeTags.map(tag => {
          const selected = language === tag;
          return <Pressable key={tag} accessibilityRole="radio" accessibilityLanguage={tag} accessibilityLabel={selfNames[tag]}
            accessibilityState={{checked:selected, selected}} android_ripple={{color:p.ripple}}
            onPress={() => {sync?.select(tag); close();}} style={[styles.row, styles.option, selected && {backgroundColor:p.selected}]}>
            <Text style={[styles.label, {color:p.text}]}>{selfNames[tag]}</Text>
            {selected && <Text accessible={false} style={[styles.check, {color:p.accent}]}>✓</Text>}
          </Pressable>;
        })}
      </View>
    </DetailModal>}
  </View>;
}

const styles = StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:10,minHeight:48,minWidth:48,paddingVertical:8},
  entry:{alignSelf:'flex-end',marginHorizontal:8},
  setting:{paddingHorizontal:4},
  option:{paddingHorizontal:12,borderRadius:8},
  label:{fontFamily:'DMSans',fontWeight:'600',fontSize:16,lineHeight:24,flex:1},
  copy:{fontFamily:'DMSans',fontSize:15,lineHeight:22,flexShrink:1},
  check:{fontSize:20,fontWeight:'600'},
  globe:{width:20,height:20,borderRadius:10,borderWidth:1.5,alignItems:'center',justifyContent:'center'},
  meridian:{width:9,height:18,borderRadius:9,borderWidth:1.5},
  equator:{position:'absolute',width:18,height:1.5},
  chevron:{width:9,height:9,borderTopWidth:2,borderRightWidth:2,transform:[{rotate:'45deg'}]},
});
