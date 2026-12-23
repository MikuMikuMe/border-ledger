import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as latency} from 'node:timers/promises';
import {build,normalizePath} from 'vite';
import {homeReport} from '../../../mobile/qa/home-evidence.mjs';
import {responses,sha256} from './web-baseline-data.mjs';

function baselineAliases(root,cwd){
  if(root===cwd||existsSync(join(root,'node_modules')))return;
  // A read-only baseline can reuse the candidate install only with the same lock and verified output hashes.
  const lock=dir=>readFileSync(join(dir,'package-lock.json'));
  assert.ok(lock(root).equals(lock(cwd)),'Baseline requires its own locked dependencies');
  const {dependencies}=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  return Object.fromEntries([...Object.keys(dependencies),'tesseract.js-core'].map(name=>
    [name,normalizePath(join(cwd,'node_modules',name))]));
}

async function inMemoryBuild(root){
  const cwd=process.cwd();
  const alias=baselineAliases(root,cwd);
  const inherited=process.env.NODE_ENV;
  // Build from each original directory because Vite includes relative paths in chunk hashes.
  process.chdir(root);
  process.env.NODE_ENV='production';
  try{
    const {output}=await build({configFile:false,envDir:false,publicDir:false,logLevel:'error',resolve:{alias},
    define:{'import.meta.env.VITE_API_BASE_URL':'""'},build:{write:false}});
    return {output,nodeEnv:process.env.NODE_ENV};
  }finally{
    if(inherited===undefined)delete process.env.NODE_ENV;
    else process.env.NODE_ENV=inherited;
    process.chdir(cwd);
  }
}

export async function bundle(variant){
  const root=resolve(variant==='baseline'?'../w04':'.');
  const {output,nodeEnv}=await inMemoryBuild(root);
  const assets=new Map(output.map(file=>['/'+file.fileName,file.code??file.source]));
  if(variant==='candidate')assets.set('/theme-boot.js',readFileSync(join(root,'public/theme-boot.js')));
  const hashes=Object.fromEntries([...assets].map(([name,body])=>[name,sha256(body)]));
  if(variant==='baseline'){
    const prior=join(root,'.omo/evidence/pulse-phase-6/run1/task-4-pulse-phase-6/web/build.json');
    assert.deepEqual(hashes,JSON.parse(readFileSync(prior,'utf8')),'Task 4 build changed');
  }
  return {variant,assets,hashes,nodeEnv};
}

const owner={userId:'owner-a',ledgerId:'ledger-0'};
const headers={'X-Ledger-Session':'synthetic','X-Ledger-Id':owner.ledgerId,'X-Ledger-User':owner.userId};
const types={js:'text/javascript',css:'text/css',html:'text/html',ttf:'font/ttf',woff2:'font/woff2'};

function asset(route,assets,path){
  const source=assets.get(path==='/app'?'/index.html':path);
  if(!source)return route.fulfill({status:404});
  return route.fulfill({body:typeof source==='string'?source:Buffer.from(source),
    contentType:types[path.split('.').at(-1)]??'text/html',
    headers:{'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'"}});
}

function report({fixture,data},params){
  const seed={transactions:fixture.transactions.filter(t=>t.ledgerId===owner.ledgerId&&t.status==='confirmed')};
  const result=homeReport(seed,{startDate:params.get('from'),endDate:params.get('to'),
    timeZone:fixture.reportingTimezone,reportingCurrency:params.get('reportingCurrency'),
    includeProvisional:false,category:null,currency:null},owner);
  result.scope.accountIds=data.accounts.map(account=>account.id).sort();
  return result;
}

function answer(cell,state,lookup,url){
  if(url.pathname==='/api/analysis/pulse')return {version:1,operation:'read',settings:{...owner,
    revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}};
  if(url.pathname==='/api/review/alerts')return {items:[],page:{limit:20,nextCursor:null},reviewCount:state.count};
  if(url.pathname==='/api/transactions')return {transactions:cell.data.transactions,reviewCount:state.count};
  if(url.pathname==='/api/reports/summary')return report(cell,url.searchParams);
  if(url.pathname==='/api/preferences')return {reportingTimezone:cell.fixture.reportingTimezone,weekStart:1,preferredCurrency:'CAD',revision:7};
  return lookup(url,state);
}

function readOnly(request,path){
  return request.method()==='GET'||(request.method()==='POST'&&path==='/api/analysis/pulse'&&request.postDataJSON().operation==='read');
}

export function interception(cell,{assets},state){
  const lookup=responses(cell.fixture,cell.data);
  return async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    if(url.origin!==cell.origin||!readOnly(request,path)){
      state.blocked.push([request.method(),path]);
      return route.abort();
    }
    if(!path.startsWith('/api/'))return asset(route,assets,path);
    const item={path,query:url.search,network:state.network,start:performance.now()};
    state.requests.push(item);
    if(item.network==='offline')return route.abort('internetdisconnected');
    if(item.network==='slow')await latency(180);
    const json=answer(cell,state,lookup,url);
    item.status=json?200:404;
    item.end=performance.now();
    return route.fulfill({headers,status:item.status,json:json??{}});
  };
}
