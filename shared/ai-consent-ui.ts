import type {AiConsentStore,AiConsentTarget} from './ai-consent';
import {aiConsentTarget} from './ai-consent';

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

/** One shared door for every place that sends to a company. */
export async function mayUseAi(store:AiConsentStore,question:AiConsentQuestion):Promise<boolean>{
  return ensureAiConsent(store,aiConsentTarget(question.provider,question.revision),question.prompt,question.labels);
}
