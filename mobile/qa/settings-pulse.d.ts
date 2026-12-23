import type {Spec} from '../src/native/specs/NativePreferences';

export function createReportingProbe(): Pick<Spec, 'readReporting' | 'startUpdateReporting'> & {
  reset(comparison: boolean): void;
};
