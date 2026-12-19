import type messages from '../shared/i18n/native';

// The API uses the English key on the wire. Clients localize it through systemMessage.
export function analysisInputError(key:keyof typeof messages){
  return new RangeError(key);
}
