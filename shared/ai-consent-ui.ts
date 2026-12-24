import type {PulseSettings} from './pulse-preferences';
import type {AiConsentStore,AiConsentTarget,AiProviderId} from './ai-consent';
import {aiAllowed,aiConsentTarget} from './ai-consent';

/**
 * The one consent question, asked by the platform that owns the buttons.
 * `request` shows exactly two buttons. Resolving false sends nothing.
 * The caller builds the localized title/message and button labels.
 */
export type AiConsentPrompt=(question:{
  title:string;message:string;allow:string;cancel:string;
})=>Promise<boolean>;

/**
 * May AI be used for this company, and if not, ask once and save?
 * Errors from reading or saving are thrown so the caller can show them;
 * nothing is sent on a failed read or a failed save.
 */
export async function ensureAiConsent(
  store:AiConsentStore,
  target:AiConsentTarget,
  prompt:AiConsentPrompt,
  labels:{title:string;message:string;allow:string;cancel:string},
):Promise<boolean>{
  if(await store.allowed(target)) return true;
  const ok=await prompt(labels);
  if(!ok) return false;
  await store.save(target);
  return true;
}

export type AiConsentQuestion={provider:string;revision:string;prompt:AiConsentPrompt;labels:{title:string;message:string;allow:string;cancel:string}};

/** The OpenAI configuration revision from a provider settings read. */
export function openAiRevision(configurations:readonly {provider:string;revision:string}[]):string{
  const revision=configurations.find(item=>item.provider==='openai')?.revision??'';
  return aiConsentTarget('openai',revision).revision;
}

/**
 * May AI be used for this company, before any preview exists? The caller
 * supplies the current configuration revision read from the provider
 * settings, so the saving yes names the configuration the server will
 * check. A saved yes for the provider counts without asking; a stored row
 * for an older revision does not, because the server refuses it. Resolving
 * false sends nothing.
 */
export type AiProviderQuestion={
  provider:AiProviderId;
  revision:()=>Promise<string>;
  read:()=>Promise<PulseSettings>;
  prompt:AiConsentPrompt;
  labels:{title:string;message:string;allow:string;cancel:string};
};

/** The consent gate without a named provider: the session names its company. */
export type AiProviderGate={
  revision:()=>Promise<string>;
  read:()=>Promise<PulseSettings>;
  prompt:AiConsentPrompt;
  labels:{title:string;message:string;allow:string;cancel:string};
};

function savedYes(profile:PulseSettings,provider:AiProviderId){
  const saved=profile.sharing.find(row=>row.provider===provider);
  return Boolean(saved?.merchantSummary&&saved?.transactionDetails);
}

/** Ask before the first preview when no saved yes for this provider exists. */
export async function mayUseAiForProvider(store:AiConsentStore,question:AiProviderQuestion):Promise<boolean>{
  const profile=await question.read();
  if(savedYes(profile,question.provider)){
    const revision=await question.revision();
    if(aiAllowed(profile,aiConsentTarget(question.provider,revision)))return true;
  }
  const ok=await question.prompt(question.labels);
  if(!ok)return false;
  await store.save(aiConsentTarget(question.provider,await question.revision()));
  return true;
}

/** Ask before the first preview for the session's company. */
export async function mayUseAiForProviderGate(store:AiConsentStore,gate:AiProviderGate,provider:AiProviderId):Promise<boolean>{
  return mayUseAiForProvider(store,{provider,revision:gate.revision,read:gate.read,prompt:gate.prompt,labels:gate.labels});
}

/** One shared door for every place that sends to a company. */
export async function mayUseAi(store:AiConsentStore,question:AiConsentQuestion):Promise<boolean>{
  return ensureAiConsent(store,aiConsentTarget(question.provider,question.revision),question.prompt,question.labels);
}
