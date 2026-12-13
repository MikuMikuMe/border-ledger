import { LanguagePicker } from '../i18n/LanguagePicker';
import { useWebLanguage } from '../i18n/web-language';
import { useState } from 'react';
import { ArrowRight, Fingerprint, ShieldCheck } from 'lucide-react';
import { ThreadField } from './ThreadField';
import './login-demo.css';

export function LoginDemo() {
  const { t } = useWebLanguage();
  const [staySignedIn, setStaySignedIn] = useState(false);
  return <main className="login-demo-page">
    <section className="thread-login login-demo-device" aria-label={t("Border Ledger login concept")}>
      <ThreadField />
      <div className="thread-brand">
        <header>{t("Border Ledger")}</header>
        <LanguagePicker />
      </div>
      <div className="thread-copy"><h1>{t("See the flow.")}<br />{t("Keep the perspective.")}</h1></div>
      <div className="thread-card-wrap"><form className="thread-card" onSubmit={event => event.preventDefault()}>
        <header className="thread-card-header"><p>{t("Continue in your verified browser.")}</p></header>
        <div className="thread-card-content"><button className="thread-sign-in" type="submit"><Fingerprint aria-hidden="true" /><span>{t("Sign in securely")}</span><ArrowRight aria-hidden="true" /></button>
          <label className="thread-remember"><input type="checkbox" checked={staySignedIn} onChange={event => setStaySignedIn(event.target.checked)} /><span>{t("Stay signed in")} <small>{t("Only on this device.")}</small></span></label>
        </div>
        <div className="thread-separator" />
        <footer className="thread-card-footer"><ShieldCheck aria-hidden="true" /><span>{t("Bank passwords never enter Border Ledger.")}</span></footer>
      </form></div>
    </section>
  </main>;
}
