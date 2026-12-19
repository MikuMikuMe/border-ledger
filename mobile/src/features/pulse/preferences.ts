import {PulsePreferenceSession} from '../../../../shared/pulse-preference-session';
import type {Spec} from '../../native/specs/NativeAnalysis';

export function mobilePulsePreferences(native:Pick<Spec,'executePulse'>){
  return new PulsePreferenceSession(async body=>JSON.parse(await native.executePulse(JSON.stringify(body))));
}
