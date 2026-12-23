import { WebLanguageProvider } from './i18n/web-language';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { LoginDemo } from './login-demo/LoginDemo';
import { applyTheme, installPulse, readTheme } from './theme';
import { installFocusModality } from './workspace-navigation';
import './styles.css';

installPulse();
installFocusModality();
applyTheme(readTheme());

const location = new URL(window.location.href);
const connectionReturn = location.pathname === '/' && ['connected', 'failed'].includes(location.searchParams.get('lunchflow') ?? '');
if (connectionReturn) window.history.replaceState(null, '', '/app?view=accounts');
const initialRoute = location.pathname === '/' && !connectionReturn
  ? 'landing'
  : location.pathname === '/mobile/authorize'
    ? 'mobile-authorization'
    : 'workspace';

const content = location.pathname === '/login-demo'
  ? <LoginDemo />
  : <App
      initialRoute={initialRoute}
      authorizationRequestId={location.searchParams.get('request_id')}
      authorizationState={location.searchParams.get('state')}
    />;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WebLanguageProvider account={initialRoute === 'workspace' && location.pathname !== '/login-demo'}>{content}</WebLanguageProvider>
  </React.StrictMode>,
);
