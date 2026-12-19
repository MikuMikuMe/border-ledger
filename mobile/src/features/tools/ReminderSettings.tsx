import React,{useEffect,useRef,useState} from 'react';
import {Linking,Text} from 'react-native';
import {localeTags} from '../../../../shared/i18n/locales';
import type {SettingsEditor,SettingsIdentity} from '../../../../shared/pulse-settings-editor';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {useMobileLanguage} from '../../i18n/mobile-language';
import local from '../../native/reminders';
import {Action,Copy} from '../finance/FinanceViews';
import {Check} from './ToolControls';

const copy={
  title:['Private reminder','私密提醒','私人提醒','プライベートな通知','Rappel privé','Recordatorio privado'],
  detail:['After 72 hours away, get one reminder for this ledger. No amounts or payment details.',
    '离开应用 72 小时后，收到一次此账本的提醒，不含金额或交易详情。','離開應用程式 72 小時後，收到一次此帳本的提醒，不含金額或交易詳情。',
    'アプリを 72 時間使わないと、この台帳の通知が一度だけ届きます。金額や支払いの詳細は表示されません。',
    'Après 72 h d’absence, recevez un seul rappel pour ce registre, sans montant ni détail de paiement.',
    'Tras 72 horas sin abrir la app, recibe un solo aviso de este libro, sin importes ni datos de pagos.'],
  phone:['Remind me on this phone','在此手机上提醒我','在這部手機上提醒我','この端末で通知する','Me le rappeler sur ce téléphone','Avisarme en este teléfono'],
  stop:['Turn off on all devices','在所有设备上关闭','在所有裝置上關閉','すべての端末でオフ','Désactiver sur tous les appareils','Desactivar en todos los dispositivos'],
  blocked:['Notifications are off. Allow them in Android, then try again.','通知已关闭。请在 Android 设置中允许通知后重试。','通知已關閉。請在 Android 設定中允許通知後重試。',
    'Android で通知を許可してから、もう一度お試しください。','Autorisez les notifications dans Android, puis réessayez.','Permite las notificaciones en Android e inténtalo de nuevo.'],
  settings:['Open Android settings','打开 Android 设置','開啟 Android 設定','Android の設定を開く','Ouvrir les paramètres Android','Abrir ajustes de Android'],
  failed:['Couldn’t confirm this phone’s setting. Try again.','无法确认此手机的设置，请重试。','無法確認此手機的設定，請重試。','設定を確認できません。もう一度お試しください。',
    'Réglage de ce téléphone non confirmé. Réessayez.','No se pudo confirmar el ajuste del teléfono. Inténtalo de nuevo.'],
} as const;

type Props={dark:boolean;editor:SettingsEditor;identity:SettingsIdentity;requesting:React.RefObject<boolean>};
export function ReminderSettings({dark,editor,identity:{userId,ledgerId},requesting}:Props){
  const index=localeTags.indexOf(useMobileLanguage().language);
  const text=(key:keyof typeof copy)=>copy[key][index];
  const [expanded,setExpanded]=useState(false);
  const [enabled,setEnabled]=useState<boolean>();
  const [failure,setFailure]=useState<'blocked'|'failed'>();
  const [saving,setSaving]=useState(false);
  const {profile}=editor.snapshot();
  const disabled=profile?.remindersDisabled;
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(requesting.current)return;
    if(!expanded&&disabled!==true)return;
    let current=true;
    setEnabled(undefined);
    local.read(userId,ledgerId,disabled===true).then(value=>{
      if(current){setEnabled(value);setFailure(undefined);}
    }).catch(()=>{if(current)setFailure('failed');});
    return ()=>{current=false;};
  },[expanded,userId,ledgerId,disabled,requesting]);

  async function allowForLedger(){
    if(!disabled)return true;
    await editor.change({remindersDisabled:false});
    const result=editor.snapshot();
    return result.phase==='saved'&&result.profile?.remindersDisabled===false;
  }

  async function enable(){
    const token=await local.request(userId,ledgerId);
    if(!mounted.current||editor.snapshot().profile!==profile)return;
    if(!token){setFailure('blocked');return;}
    if(!await allowForLedger()||!mounted.current)return;
    const saved=await local.activate(token);
    setEnabled(saved);
    if(!saved)setFailure('blocked');
  }

  async function change(all=false){
    if(requesting.current)return;
    requesting.current=true;
    setSaving(true);
    setFailure(undefined);
    try{
      if(!all&&!enabled)return await enable();
      await local.stop(userId,ledgerId);
      setEnabled(false);
      if(all&&mounted.current)await editor.change({remindersDisabled:true});
    }catch{setFailure('failed');}
    finally{requesting.current=false;setSaving(false);}
  }

  const busy=editor.busy||saving;
  return <>
    <Action dark={dark} variant="disclosure" label={text('title')} expanded={expanded} onPress={()=>setExpanded(!expanded)}/>
    {expanded&&<>
      <Copy dark={dark} muted>{text('detail')}</Copy>
      <Check dark={dark} label={text('phone')} checked={enabled===true} disabled={busy||enabled===undefined||(!profile&&!enabled)}
        onPress={()=>void change()}/>
      {failure&&<Text accessibilityLiveRegion="polite" style={{...pulseText.support,color:palette(dark).error}}>{text(failure)}</Text>}
      {failure==='blocked'&&<Action dark={dark} label={text('settings')} onPress={()=>void Linking.openSettings().catch(()=>setFailure('failed'))}/>}
      {disabled===false&&<Action dark={dark} label={text('stop')} disabled={busy} onPress={()=>void change(true)}/>}
    </>}
  </>;
}
