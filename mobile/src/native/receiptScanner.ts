import {NativeModules} from 'react-native';

export default {
  scan:():Promise<string|null>=>NativeModules.NativeReceiptScanner.scan(),
  scanForCloud:():Promise<string|null>=>NativeModules.NativeReceiptScanner.scanForCloud(),
};
