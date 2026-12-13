import type {TurboModule, CodegenTypes} from 'react-native';
import {TurboModuleRegistry} from 'react-native';
type Operation = {operationId: string; kind: string; status: string; updatedAt: string; resultId: string | null};
export type ReportingOperationRequest = {operationId: string; expectedRevision: number; value: ReportingUpdate};
export type Display = {appearanceMode: string; filter: string; reducedMotion: boolean};
export type Reporting = {reportingTimezone: string; weekStart: number; preferredCurrency: string | null; revision: number; updatedAt: string | null};
export type ReportingUpdate = {reportingTimezone: string; weekStart: number; preferredCurrency: string | null};
export type AccountLanguageResponse = {status: number; language: string | null; revision: number};
export interface Spec extends TurboModule {
  getConstants(): {versionName: string; versionCode: string};
  getSnapshot(): Promise<Display>;
  updateDisplay(value: Display): Promise<Display>;
  setActiveLanguage(sessionEpoch: string, language: string): Promise<void>;
  getDeviceLocales(): Promise<string[]>;
  isLanguageOnline(): Promise<boolean>;
  readonly onLanguageOnline: CodegenTypes.EventEmitter<boolean>;
  readAccountLanguage(sessionEpoch: string): Promise<AccountLanguageResponse>;
  patchAccountLanguage(sessionEpoch: string, language: string, expectedRevision: number): Promise<AccountLanguageResponse>;
  readLanguageCache(sessionEpoch: string): Promise<string | null>;
  writeLanguageCache(sessionEpoch: string, value: string): Promise<void>;
  readReporting(): Promise<Reporting>;
  startUpdateReporting(request: ReportingOperationRequest): Promise<Operation>;
  readonly onChanged: CodegenTypes.EventEmitter<Display>;
}
export default TurboModuleRegistry.getEnforcing<Spec>('NativePreferences');
