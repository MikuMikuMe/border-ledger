import type {CodegenTypes, TurboModule} from 'react-native';
import {TurboModuleRegistry} from 'react-native';

export type UpdateSnapshot = {
  phase: string;
  versionName: string;
  versionCode: string;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
};

export interface Spec extends TurboModule {
  getSnapshot(): Promise<UpdateSnapshot>;
  check(manual: boolean): Promise<UpdateSnapshot>;
  later(): Promise<UpdateSnapshot>;
  download(): Promise<UpdateSnapshot>;
  cancel(): Promise<UpdateSnapshot>;
  install(): Promise<UpdateSnapshot>;
  openSettings(): Promise<UpdateSnapshot>;
  readonly onChanged: CodegenTypes.EventEmitter<UpdateSnapshot>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeAppUpdate');
