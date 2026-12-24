import {openAiRevision} from '../../shared/ai-consent-ui';
import type {LedgerApi} from '../domain/api';

/** The current OpenAI configuration revision for the one-time consent. */
export async function openAiConfigurationRevision(api:LedgerApi){
  const settings=await api<{configurations:{provider:string;revision:string}[]}>('/api/analysis');
  return openAiRevision(settings.configurations);
}
