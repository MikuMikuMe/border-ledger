import {getReportWindows,type ReportingTimezone} from '../src/domain/reporting';
import {askRequests,type AskReply,type AskStep,type PulseQuestion,type PulseText} from '../shared/pulse-operations';
import {readableAmounts} from './ai-amounts';
import type {Route} from './ai-http-common';
import {requestAiAnalysis} from './ai-provider';
import {askReply,wantedLooks} from './ask-reply';
import {runLooks,type Look} from './ask-tools';
import {searchesWeb,searchWeb} from './ask-web';

type Disclosure=PulseText&{endpoint:string;model:string;configurationRevision:string;prompt:string};
const rounds=askRequests-1,longest=75000;

function step({what,category,shop,from,to,month}:Look):AskStep{
  const about=shop??category??month;
  return {what,...(about?{about}:{}),...(from?{from}:{}),...(to?{to}:{})};
}

function begin(route:Route,text:Disclosure,credential:string){
  const ask=text.ask!,fetcher=route.env.fetcher??fetch,end=Date.now()+longest;
  const {timeZone,reportingCurrency}=ask.selection;
  const today=getReportWindows(new Date(),timeZone as ReportingTimezone)[0].end;
  const currency:string=reportingCurrency??JSON.parse(text.prompt.slice(text.prompt.lastIndexOf('\n{')+1)).currency;
  const done:Pick<AskReply,'steps'|'sources'>={steps:[],sources:[]},seen:{looks:Look[];found:string}[]=[];
  return {route,text,credential,fetcher,end,done,seen,scope:{ask,today,timeZone,currency},searches:searchesWeb(text.provider,text.endpoint),prompt:text.prompt};
}
type Talk=ReturnType<typeof begin>;
type Allowed=()=>Promise<boolean>;

function add(talk:Talk,found:unknown){talk.prompt+='\n'+JSON.stringify(found);}

async function searchFirst(talk:Talk,query:string){
  const {text,credential,fetcher,done}=talk;
  done.steps.push({what:'web',about:query});
  try{
    const web=await searchWeb(query,text.model,credential,fetcher);
    done.sources=web.sources;
    add(talk,{webResult:{query,...web}});
  }catch{add(talk,{webResult:{query,unavailable:'The search gave no usable result.'}});}
}

function request({route,text:{provider,endpoint,model},credential,fetcher,end,prompt}:Talk){
  const left=end-Date.now();
  return requestAiAnalysis({provider,endpoint,model,prompt,credential,json:true,timeoutMs:Math.max(5000,Math.min(30000,left)),appOrigin:route.env.origin},fetcher);
}

// Only the person's own words. An amount that the AI gave earlier may have been wrong.
function typed({question,history=[]}:PulseQuestion){return [question,...history.map(turn=>turn.question)].join('\n');}

async function finish({route,prompt,done,seen,scope,searches}:Talk,raw:string){
  const answer=askReply(raw,prompt,done,typed(scope.ask)),reply=searches?answer:{...answer,search:null};
  // An answer about records that changed meanwhile would be wrong.
  const now=await Promise.all(seen.map(item=>runLooks(route,item.looks,scope)));
  return now.every((found,index)=>JSON.stringify(found)===seen[index].found)?reply:null;
}

async function lookUp(talk:Talk,looks:Look[],lastRound:boolean){
  const {route,scope,seen,done,end}=talk;
  const found=await runLooks(route,looks,scope);
  seen.push({looks,found:JSON.stringify(found)});
  done.steps.push(...found.filter(item=>!item.refused).map(item=>step(item.asked)));
  add(talk,readableAmounts({lookedUp:found.map(({asked,found:value})=>({asked,found:value}))},scope.currency));
  if(lastRound||end-Date.now()<15000)talk.prompt+='\nThat was the last look-up. Answer now.';
}

// Permission can be withdrawn while a search or a look-up runs. The next request would carry what it found.
async function searchAllowed(talk:Talk,allowed:Allowed){
  const {web}=talk.scope.ask;
  if(!web||!talk.searches)return true;
  await searchFirst(talk,web);
  return allowed();
}

async function lookUpAllowed(talk:Talk,looks:Look[],{allowed,last}:{allowed:Allowed;last:boolean}){
  if(!await allowed())return false;
  await lookUp(talk,looks,last);
  return allowed();
}

function wanted({scope:{ask}}:Talk,raw:string){return ask.lookups?wantedLooks(raw):[];}

// The AI reads, looks something up, reads again, and answers. Every step stays inside what this person approved.
export async function converse(route:Route,text:Disclosure,credential:string,allowed:Allowed):Promise<AskReply|null>{
  const talk=begin(route,text,credential);
  if(!await searchAllowed(talk,allowed))return null;
  for(let round=0;round<=rounds;round++){
    const raw=await request(talk),looks=wanted(talk,raw);
    if(!looks.length)return finish(talk,raw);
    if(round===rounds)break;
    if(!await lookUpAllowed(talk,looks,{allowed,last:round===rounds-1}))return null;
  }
  // It asked for more than it may have. A question with no answer is better than an invented one.
  throw Error('The AI did not reach an answer.');
}
