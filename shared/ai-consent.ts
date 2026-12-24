import type {PulsePreferenceSession} from './pulse-preference-session';
import type {PulseSettings} from './pulse-preferences';
import {translate, type Locale} from './i18n/index';

export type AiProviderId='openai'|'anthropic'|'deepseek'|'azure';
/** The company that receives the data and the company whose yes is saved are the same one. */
export type AiConsentTarget={provider:AiProviderId;revision:string};

/**
 * One acceptance for the whole app. Reading it never sends anything to a
 * provider; it only asks the saved Pulse settings whether this person has
 * already allowed AI for the provider revision they are about to use.
 * Saving it goes through the same preview -> confirm flow as Settings and
 * as Ask's consent(), so a yes in any place counts everywhere.
 */
export interface AiConsentStore {
  allowed(target:AiConsentTarget):Promise<boolean>;
  save(target:AiConsentTarget):Promise<PulseSettings>;
}

export const aiConsentProviderNames:Record<AiProviderId,string>={openai:'OpenAI',anthropic:'Anthropic',deepseek:'DeepSeek',azure:'Microsoft'};
const providerNames=aiConsentProviderNames;
const imageProviderNames:Record<string,string>={azure:'Microsoft Document Intelligence'};

/** Company name for the question; azure is the OCR provider id for Microsoft. */
export function aiProviderName(provider:AiProviderId|string):string{
  return provider==='azure'?'Microsoft':providerNames[provider as AiProviderId]??imageProviderNames[provider]??provider;
}

export function isAiProviderId(provider:unknown):provider is AiProviderId{
  return provider==='openai'||provider==='anthropic'||provider==='deepseek'||provider==='azure';
}

function usableRevision(revision:unknown):revision is string{
  if(typeof revision!=='string')return false;
  return Boolean(revision.trim());
}

/** A revision that can never name a saved configuration is not a consent target. */
export function aiConsentTarget(provider:unknown,revision:unknown):AiConsentTarget{
  if(!isAiProviderId(provider))throw new RangeError('AI provider settings changed; review the request again');
  if(!usableRevision(revision))throw new RangeError('AI provider settings changed; review the request again');
  return {provider,revision};
}

export function aiAllowed(profile:PulseSettings,target:AiConsentTarget):boolean{
  return profile.sharing.some(row=>row.provider===target.provider&&row.configurationRevision===target.revision&&row.merchantSummary&&row.transactionDetails);
}

export function createAiConsentStore(session:PulsePreferenceSession):AiConsentStore{
  return {
    async allowed(target){
      const profile=await session.read();
      return aiAllowed(profile,target);
    },
    async save(target){
      const sharing={provider:target.provider,configurationRevision:target.revision,merchantSummary:true,transactionDetails:true};
      return (await session.review({sharing})).approve();
    },
  };
}

export const aiConsentTexts={
  title:'Allow AI?',
  body:'{provider} will receive what you choose to use here. It may charge for its answers. You can switch this off in Settings.',
  allow:'Allow',
  cancel:'Cancel',
} as const;

export function aiConsentMessage(provider:AiProviderId|string,locale:Locale='en'):string{
  return translate(locale,aiConsentTexts.body,{provider:aiProviderName(provider)});
}
