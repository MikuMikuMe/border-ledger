import {NativeModules,PermissionsAndroid,Platform} from 'react-native';

const bridge=()=>NativeModules.NativeReminders;
export default {
  read:async(user:string,ledger:string,disabled:boolean):Promise<boolean>=>bridge().read(user,ledger,disabled),
  stop:(user:string,ledger:string):Promise<void>=>bridge().stop(user,ledger),
  activate:(token:string):Promise<boolean>=>bridge().activate(token),
  async request(user:string,ledger:string):Promise<string|null>{
    const token:string=await bridge().begin(user,ledger);
    if(Number(Platform.Version)>=33){
      const result=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      if(result!==PermissionsAndroid.RESULTS.GRANTED)return null;
    }
    return await bridge().permitted(token)?token:null;
  },
};
