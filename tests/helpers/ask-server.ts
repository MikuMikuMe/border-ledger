import {vi} from 'vitest';
import type {AskServices} from '../../shared/ask-thread';
import type {PulseRequest,PulseText} from '../../shared/pulse-operations';
import type {PulseSharing} from '../../shared/pulse-preferences';

type Reply=Awaited<ReturnType<AskServices['send']>>;
type Person={userId:string;ledgerId:string};
export const askConfig={provider:'openai',revision:'c1',model:'fixture'} as const;
export const spoken=(analysis:string,extra:object={}):Reply=>({version:1,operation:'confirm',analysis,reply:{answer:analysis,next:[],remember:null,unchecked:[],steps:[],search:null,sources:[],...extra}});
export const consentRow=(revision:string=askConfig.revision):PulseSharing=>({provider:'openai',configurationRevision:revision,merchantSummary:true,transactionDetails:true});

function stepName(body:PulseRequest){
  const change='change' in body?body.change:undefined;
  if(body.operation==='preview'&&change)return body.operation+' '+change.kind;
  return body.operation;
}
function freshProof(){return {previewHash:'a'.repeat(64),nonce:'x'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300};}
function isReadOrEdit(body:PulseRequest){return body.operation==='read'||body.operation==='edit';}
/** The server's side of Ask for one person: it keeps their settings, signs what it is shown, and counts each question that reaches the AI. */
export function askServer(person:Person,{allowed=true,answer=()=>spoken('Rail rose.')}:{allowed?:boolean;answer?:(change:PulseText)=>Reply|Promise<Reply>}={}){
  const settings={...person,revision:1,forgetGeneration:0,defaultScreen:'chart' as const,learningPaused:true,remindersDisabled:true,sharing:allowed?[consentRow()]:[] as PulseSharing[],memory:[]};
  const fails:Partial<Record<string,unknown>>={},asked:PulseText[]=[];
  const seen:PulseRequest[]=[];
  function save(change:object){
    if('sharing' in change)settings.sharing=[change.sharing as PulseSharing];
    settings.revision++;
  }
  const textFields=()=>({endpoint:'https://example.org',model:askConfig.model,configurationRevision:settings.sharing[0]?.configurationRevision??askConfig.revision,prompt:'Prepared'});
  async function handle(body:PulseRequest):Promise<unknown>{
    if(body.operation==='edit')save(body.change);
    if(isReadOrEdit(body))return {version:1,operation:body.operation,settings:structuredClone(settings)};
    if(!('change' in body))throw Error('Unexpected request');
    if(body.operation==='confirm'){asked.push(body.change as PulseText);return answer(body.change as PulseText);}
    return {version:1,operation:'preview',...person,proof:freshProof(),disclosure:{...body.change,...(body.change.kind==='text'?textFields():{})}};
  }
  const send=vi.fn(async(body:PulseRequest)=>{
    seen.push(structuredClone(body));
    const name=stepName(body);
    if(fails[name]){const error=fails[name];delete fails[name];throw error;}
    return await handle(body) as Reply;
  });
  return {send,settings,asked,
    /** The steps so far, such as "read", "preview text" or "confirm". */
    steps:()=>seen.map(stepName),
    /** The next step with this name fails once. */
    fail(name:string,error:unknown=Error('offline')){fails[name]=error;}};
}
