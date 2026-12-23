import {json,type Route} from './ai-http-common';
import {paymentIdOf} from './receipt-items-input';
import {correctName,readReceipt,saveReceipt} from './receipt-items-store';
import {nameReceipt} from './receipt-names';

type Body=Record<string,unknown>;
const root='/receipt-items';
const noPayment=()=>json({code:'not_found',message:'This payment or receipt line was not found.'},404);
const answer=(value:object|null,status=200)=>value?json(value,status):noPayment();

export async function readReceiptRoute(request:Request,path:string,{db,context}:Route):Promise<Response|null> {
  if(path!==root||request.method!=='GET')return null;
  return json({receipt:await readReceipt(db,context,paymentIdOf(new URL(request.url).searchParams.get('transactionId')))});
}
const actions:Record<string,(route:Route,body:Body)=>Promise<Response>>={
  [root]:async({db,context},body)=>answer(await saveReceipt(db,context,body),201),
  [root+'/name']:async({db,context},body)=>{const receipt=await correctName(db,context,body);return answer(receipt&&{receipt});},
  [root+'/names']:async(route,body)=>answer(await nameReceipt(route,body)),
};
export async function postReceiptRoute(path:string,body:Body,route:Route):Promise<Response|null> {
  return Object.hasOwn(actions,path)?actions[path](route,body):null;
}
