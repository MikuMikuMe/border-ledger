import {vi} from 'vitest';
import type {AskServices} from '../../shared/ask-thread';
import type {PulseRequest,PulseText} from '../../shared/pulse-operations';
import type {PulseSettings,PulseSharing} from '../../shared/pulse-preferences';

type Reply=Awaited<ReturnType<AskServices['send']>>;
type Person={userId:string;ledgerId:string};
type ServerOptions={allowed?:boolean;answer?:(change:PulseText)=>Reply|Promise<Reply>};
export const askConfig={provider:'openai',revision:'c1',model:'fixture'} as const;
export const spoken=(analysis:string,extra:object={}):Reply=>({version:1,operation:'confirm',analysis,reply:{answer:analysis,next:[],remember:null,unchecked:[],steps:[],search:null,sources:[],...extra}});
export const consentRow=(revision:string=askConfig.revision):PulseSharing=>({provider:'openai',configurationRevision:revision,merchantSummary:true,transactionDetails:true});

function initialSettings(person:Person,allowed:boolean):PulseSettings {
  return {
    ...person,
    revision:1,
    forgetGeneration:0,
    defaultScreen:'chart',
    learningPaused:true,
    remindersDisabled:true,
    sharing:allowed?[consentRow()]:[],
    memory:[],
  };
}
function stepName(body:PulseRequest){
  const change='change' in body?body.change:undefined;
  if(body.operation==='preview'&&change)return body.operation+' '+change.kind;
  return body.operation;
}
function freshProof(){return {previewHash:'a'.repeat(64),nonce:'x'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300};}
function isReadOrEdit(body:PulseRequest){return body.operation==='read'||body.operation==='edit';}
function withTextFields(change:object,settings:PulseSettings){
  return {
    ...change,
    endpoint:'https://example.org',
    model:askConfig.model,
    configurationRevision:settings.sharing[0]?.configurationRevision??askConfig.revision,
    prompt:'Prepared',
  };
}
function disclosureFor(body:{change:object},settings:PulseSettings){
  const change=body.change;
  if(!('kind' in change)||change.kind!=='text')return {...change};
  return withTextFields(change,settings);
}
type Store={settings:PulseSettings;asked:PulseText[]};
type Session={person:Person;store:Store;answer:(change:PulseText)=>Reply|Promise<Reply>};

function saveSharing(store:Store,change:object){
  if('sharing' in change)store.settings.sharing=[change.sharing as PulseSharing];
  store.settings.revision++;
}

function previewReply(session:Session,body:PulseRequest){
  return {version:1,operation:'preview' as const,...session.person,proof:freshProof(),disclosure:disclosureFor(body as {change:object},session.store.settings)};
}

async function answerRequest(session:Session,body:PulseRequest):Promise<unknown>{
  if(body.operation==='edit')saveSharing(session.store,body.change);
  if(isReadOrEdit(body))return {version:1,operation:body.operation,settings:structuredClone(session.store.settings)};
  if(!('change' in body))throw Error('Unexpected request');
  if(body.operation==='confirm'){
    session.store.asked.push(body.change as PulseText);
    return session.answer(body.change as PulseText);
  }
  return previewReply(session,body);
}

function makeSend(session:Session,seen:PulseRequest[],fails:Partial<Record<string,unknown>>){
  return vi.fn(async(body:PulseRequest)=>{
    seen.push(structuredClone(body));
    const name=stepName(body);
    if(fails[name]){const error=fails[name];delete fails[name];throw error;}
    return await answerRequest(session,body) as Reply;
  });
}

/** The server's side of Ask for one person: it keeps their settings, signs what it is shown, and counts each question that reaches the AI. */
export function askServer(person:Person,{allowed=true,answer=()=>spoken('Rail rose.')}:ServerOptions={}){
  const store:Store={settings:initialSettings(person,allowed),asked:[]};
  const session:Session={person,store,answer};
  const fails:Partial<Record<string,unknown>>={},seen:PulseRequest[]=[];
  const send=makeSend(session,seen,fails);
  return {send,settings:store.settings,asked:store.asked,
    /** The steps so far, such as "read", "preview text" or "confirm". */
    steps:()=>seen.map(stepName),
    /** The next step with this name fails once. */
    fail(name:string,error:unknown=Error('offline')){fails[name]=error;}};
}
