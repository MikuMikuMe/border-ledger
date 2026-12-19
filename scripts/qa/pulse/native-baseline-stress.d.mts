export function stressSeed(today:string):{
  id:string;
  transactions:{id:string;merchant:string;rateDate:string}[];
  categories:{name:string;parent:string|null}[];
};
export function faultPort<T>(refresh:()=>T,pause:(ms:number)=>Promise<void>,log:(mode:string)=>void,startupReads?:number):()=>Promise<T>;
