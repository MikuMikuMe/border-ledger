import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronRight, Globe } from 'lucide-react';
import { localeTags, selfNames, type Locale } from '../../shared/i18n/locales';
import { useWebLanguage } from './web-language';
import './language-picker.css';

function SyncStatus() {
  const { status, sync, t } = useWebLanguage();
  if (status === 'idle') return null;
  return <div className="language-sync" role="status">
    {status === 'pending' && t('Waiting to sync')}
    {status === 'error' && <>{t('Couldn’t sync language')} <button type="button" onClick={() => sync.refresh()}>{t('Retry')}</button></>}
    {status === 'conflict' && <>
      <button type="button" onClick={() => sync.useAccountLanguage()}>{t('Use account language')}</button>
      <button type="button" onClick={() => sync.keepMyChoice()}>{t('Keep my choice')}</button>
    </>}
  </div>;
}

function nextOption(key: string, index: number) {
  const count = localeTags.length;
  return { ArrowDown: (index + 1) % count, ArrowUp: (index + count - 1) % count, Home: 0, End: count - 1 }[key];
}

export function LanguagePicker({ setting = false }: { setting?: boolean }) {
  const { language, userId, account, sync, t } = useWebLanguage();
  const [open, setOpen] = useState(false);
  const element = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const choices = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const historyClosing = useRef(false);
  const wantsOpen = useRef(false);
  const ownsHistoryEntry = () => history.state?.languagePicker === id;
  const show = () => {
    wantsOpen.current = true;
    if (!historyClosing.current && !ownsHistoryEntry()) history.pushState({ ...history.state, languagePicker: id }, '');
    setOpen(true);
  };
  const close = (restoreFocus = true) => {
    wantsOpen.current = false;
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
    if (ownsHistoryEntry() && !historyClosing.current) {
      historyClosing.current = true;
      history.back();
    }
  };
  const select = (choice: Locale) => {
    const usingFallback = userId && account.language === null;
    if (choice !== language || usingFallback) sync.select(choice);
    close();
  };
  useLayoutEffect(() => {
    if (open) choices.current[localeTags.indexOf(language)]?.focus({ preventScroll: true });
  }, [open, language]);
  useEffect(() => {
    const back = () => {
      if (historyClosing.current) {
        historyClosing.current = false;
        if (wantsOpen.current) history.pushState({ ...history.state, languagePicker: id }, '');
      } else if (wantsOpen.current && !ownsHistoryEntry()) {
        wantsOpen.current = false;
        setOpen(false);
        trigger.current?.focus({preventScroll: true});
      }
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [id]);
  function move(event: KeyboardEvent, index: number) {
    const next = nextOption(event.key, index);
    if (next !== undefined) { event.preventDefault(); choices.current[next]?.focus(); }
  }
  return <div ref={element} className={'language-picker' + (setting ? ' language-setting' : '')}
    onBlur={event => { if (event.relatedTarget && open && !element.current?.contains(event.relatedTarget)) close(false); }}
    onKeyDown={event => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <button className="language-trigger" ref={trigger} type="button" aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? id : undefined} aria-label={t('Language: {language}', { language: selfNames[language] })}
      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); show(); } }}
      onClick={() => open ? close() : show()}>
      <Globe size={18} aria-hidden="true" />{setting && <strong>{t('Language')}</strong>}
      <span lang={language}>{selfNames[language]}</span>{setting && <ChevronRight size={16} aria-hidden="true" />}
    </button>
    {open && <><div className="language-dismiss" aria-hidden="true" onPointerDown={event => {event.preventDefault(); close();}} />
    <div id={id} role="listbox" aria-label={t('Choose language')} className="language-list">
      {localeTags.map((choice, index) => <button type="button" key={choice} role="option" aria-selected={choice === language}
        tabIndex={choice === language ? 0 : -1} ref={node => { choices.current[index] = node; }}
        lang={choice} onClick={() => select(choice)} onKeyDown={event => move(event, index)}>
        {selfNames[choice]}{choice === language && <Check size={16} aria-hidden="true" />}
      </button>)}
    </div></>}
    <SyncStatus />
  </div>;
}
