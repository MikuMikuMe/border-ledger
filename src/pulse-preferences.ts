import {PulsePreferenceSession} from '../shared/pulse-preference-session';

type PreferenceApi=(path:string,init:RequestInit)=>Promise<unknown>;

export function webPulsePreferences(api:PreferenceApi){
  return new PulsePreferenceSession(body=>api('/api/analysis/pulse',{
    method:'POST',body:JSON.stringify(body),cache:'no-store',
  }));
}
