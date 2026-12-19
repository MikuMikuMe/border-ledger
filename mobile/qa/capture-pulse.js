import {capture} from '../src/dev/toolsFixtures';

export function captureProbe({missing},ports){
  const profile={...capture.profiles[0],sourceProfileId:'boc',displayName:'Bank of China · WeChat',
    instrumentLabel:'Card · 1234',accountId:'Everyday',currencies:['CAD','CNY']};
  let state={...capture,profiles:[profile],selectedSourceProfileId:'boc',apiHealth:'NotPaired'};
  if(missing)state={...state,notificationAccess:'Missing',health:'NotificationAccessRequired',sourceTest:'NotRun'};
  const snapshot=async()=>state;
  const health=missing?
    {listenerPermission:'REVOKED',pendingCount:0,storedIntakeCount:0,upload:'UNKNOWN',uploadRetryAttempt:0}:
    {listenerPermission:'GRANTED',pendingCount:2,storedIntakeCount:2,upload:'RETRY_PENDING',uploadRetryAttempt:1};
  return {
    getSnapshot:snapshot,refresh:snapshot,
    getRuntimeHealth:async()=>({...await ports.getRuntimeHealth(),listenerConnected:!missing,...health}),
    selectSource:async({sourceProfileId,currency})=>{
      if(sourceProfileId!=='boc'||!profile.currencies.includes(currency))throw Error('Unknown scope');
      state={...state,selectedCurrency:currency,sourceTest:'NotRun',health:missing?'NotificationAccessRequired':'SourceTestRequired'};
      return state;
    },
    requestSourceTest:async()=>{
      if(missing)throw Error('Listener unavailable');
      state={...state,sourceTest:'Awaiting'};
      return state;
    },
  };
}
