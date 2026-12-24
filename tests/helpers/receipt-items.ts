import {vi} from 'vitest';
import {handleAiApi} from '../../worker/ai-http';
import {saveAiConfiguration} from '../../worker/ai-store';
import type {FinancialContext} from '../../worker/financial-authority';
import type {SavedReceipt} from '../../shared/receipt-items';
import {createSqliteD1Fixture} from './sqlite-d1';
import {OWNER_LEDGER,seedTenants} from './tenants';

export const origin='https://ledger.example',secret='ab'.repeat(32);
const endpoints={openai:'https://api.openai.com/v1/chat/completions',anthropic:'https://api.anthropic.com/v1/messages'};
export const request=(name:string)=>name.padEnd(16,'_');
export const payment={accountId:'owner-account',date:'2026-11-20',merchant:'North Barn #1204',category:'Food',currency:'CAD',kind:'expense',amount:'15.88'};
export const items=[{printed:'KS ORG PNT BTR',amount:'9.99',kind:'food'},{printed:'BANANAS',amount:'2.39',quantity:0.545,unit:'kg',kind:'food',foodGroup:'fruit',nameSource:'printed',sure:true}];

export async function receiptLedger() {
  const fixture=createSqliteD1Fixture(),{db}=fixture,fetcher=vi.fn<typeof fetch>();
  await seedTenants(db);
  async function call(method:string,path:string,body?:unknown,context:FinancialContext=OWNER_LEDGER) {
    const response=await handleAiApi(new Request(origin+'/api/analysis'+path,{method,...body===undefined?{}:{body:JSON.stringify(body)}}),{db,context,root:'/api/analysis',env:{secret,origin,fetcher}});
    return {status:response!.status,body:await response!.json() as {receipt:SavedReceipt;transactionId:string;result?:string}};
  }
  const post=(path:string,body:unknown,context?:FinancialContext)=>call('POST',path,body,context);
  const read=async(id:string,context?:FinancialContext)=>(await call('GET','/receipt-items?transactionId='+encodeURIComponent(id),undefined,context)).body.receipt;
  const count=(table:string)=>db.prepare('SELECT count(*) AS n FROM '+table).first<number>('n');
  async function allowAi(provider:'openai'|'anthropic'='openai') {
    await saveAiConfiguration(db,OWNER_LEDGER,{provider,endpoint:endpoints[provider],model:'test',credential:'made-up-key'},{secret,appOrigin:origin});
    await db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES('personal','owner') ON CONFLICT DO NOTHING").run();
    await db.prepare("INSERT OR REPLACE INTO pulse_sharing SELECT ledger_id,user_id,provider,revision,1,1 FROM ai_credentials WHERE ledger_id='personal' AND provider=?").bind(provider).run();
  }
  return {...fixture,fetcher,post,read,count,allowAi};
}
export type ReceiptLedger=Awaited<ReturnType<typeof receiptLedger>>;
export const chat=(value:unknown)=>Response.json({choices:[{message:{content:typeof value==='string'?value:JSON.stringify(value)}}]});
export const found=(name:unknown,url='https://shop.example/product')=>Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(name)+'\nThe shop shows it.',annotations:url?[{type:'url_citation',url}]:[]}]}]});
