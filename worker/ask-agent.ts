import {getReportWindows,type ReportingTimezone} from '../src/domain/reporting';
import type {AskReply,AskStep,PulseText} from '../shared/pulse-operations';
import {readableAmounts} from './ai-amounts';
import type {Route} from './ai-http-common';
import {requestAiAnalysis} from './ai-provider';
import {askReply,wantedLooks} from './ask-reply';
import {runLooks,type Look} from './ask-tools';
import {searchesWeb,searchWeb} from './ask-web';

type Disclosure=PulseText&{endpoint:string;model:string;configurationRevision:string;prompt:string};
const rounds=3,longest=75000;

function step({what,category,shop,from,to,month}:Look):AskStep{
  const about=shop??category??month;
  return {what,...(about?{about}:{}),...(from?{from}:{}),...(to?{to}:{})};
}

// The AI reads, looks something up, reads again, and answers. Every step stays inside what this person approved.
export async function converse(route:Route,text:Disclosure,credential:string,allowed:()=>Promise<boolean>):Promise<AskReply|null>{
  const {provider,endpoint,model}=text,ask=text.ask!,fetcher=route.env.fetcher??fetch,end=Date.now()+longest;
  const {timeZone,reportingCurrency}=ask.selection;
  const today=getReportWindows(new Date(),timeZone as ReportingTimezone)[0].end;
  const currency=reportingCurrency??JSON.parse(text.prompt.slice(text.prompt.lastIndexOf('\n{')+1)).currency;
  const done:Pick<AskReply,'steps'|'sources'>={steps:[],sources:[]};
  const seen:{looks:Look[];found:string}[]=[],scope={ask,today,timeZone,currency};
  let prompt=text.prompt;
  const add=(found:unknown,last:boolean)=>{prompt+='\n'+JSON.stringify(found)+(last?'\nThat was the last look-up. Answer now.':'');};
  const searches=searchesWeb(provider,endpoint);
  if(ask.web&&searches){
    done.steps.push({what:'web',about:ask.web});
    try{
      const web=await searchWeb(ask.web,model,credential,fetcher);
      done.sources=web.sources;
      add({webResult:{query:ask.web,...web}},false);
    }catch{add({webResult:{query:ask.web,unavailable:'The search gave no usable result.'}},false);}
    if(!await allowed())return null;
  }
  for(let round=0;;round++){
    // Permission can be withdrawn while a look-up runs. The next request would carry what it found.
    if(round&&!await allowed())return null;
    const left=end-Date.now();
    const raw=await requestAiAnalysis({provider,endpoint,model,prompt,credential,json:true,timeoutMs:Math.max(5000,Math.min(30000,left)),appOrigin:route.env.origin},fetcher);
    const looks=ask.lookups?wantedLooks(raw):[];
    if(!looks.length){
      const answer=askReply(raw,prompt,done),reply=searches?answer:{...answer,search:null};
      // An answer about records that changed meanwhile would be wrong.
      const now=await Promise.all(seen.map(item=>runLooks(route,item.looks,scope)));
      return now.every((found,index)=>JSON.stringify(found)===seen[index].found)?reply:null;
    }
    // It asked for more than it may have. A question with no answer is better than an invented one.
    if(round===rounds)throw Error('The AI did not reach an answer.');
    if(!await allowed())return null;
    const found=await runLooks(route,looks,scope);
    seen.push({looks,found:JSON.stringify(found)});
    done.steps.push(...found.filter(item=>!item.refused).map(item=>step(item.asked)));
    add(readableAmounts({lookedUp:found.map(({asked,found:value})=>({asked,found:value}))},currency),round===rounds-1||end-Date.now()<15000);
  }
}
