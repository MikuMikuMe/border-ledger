import {seedLedger} from './seed.mjs';

export const homeOwner={userId:'ux-user',ledgerId:'ux-ledger'};
const entries=[
  ['Market',10000,'Groceries'],['Page One',8800,'Books','CNY'],['Page One',-1000,'Books','CNY'],
  ['Bakery',3138,'Food'],['Harbour Hotel',25000,'Travel'],['Union Rail',18000,'Transport'],
  ['Paper Lantern',13000,'Dining'],['Maple Kitchen',11000,'Dining'],['Sephora',3000,'Skin Care'],['Northwind Mobile',3500,'Subscription'],
];
const prior=[['Market',12000,'Groceries'],...entries.slice(1,5),['Union Rail',2000,'Transport'],
  ...entries.slice(6,8),['City Taxi',5000,'Taxi'],['Northwind Mobile',3500,'Bill']];

export function comparisonSeed(day,missing=false){
  const base=seedLedger(50,day);
  const start=new Date(day+'T16:00:00Z');
  const rows=(data,offset)=>data.map(([merchant,amount,category,currency='CAD'],i)=>{
    const date=new Date(start);
    date.setUTCDate(i===9?Math.min(10,start.getUTCDate()):1+Math.round(i*(start.getUTCDate()-1)/8));
    date.setUTCMonth(start.getUTCMonth()+offset);
    return {...base.transactions[0],id:'pulse-'+offset+'-'+i,merchant,category,currency,occurredAt:date.toISOString(),
      signedMinorUnits:String(amount),sourceAmountMinor:String(-amount),kind:amount<0?'refund':'expense'};
  });
  const provisional={...base.transactions[0],id:'coffee-alert',merchant:'Morning Cafe',currency:'CAD',
    status:'provisional',sourceLabel:'alert',category:'Dining',signedMinorUnits:'700',sourceAmountMinor:'-700'};
  return {...base,missing,id:'comparison-'+day,transactions:[...rows(entries,0).reverse(),provisional,...rows(prior,-1).reverse()]};
}

function conversionReason(target,native,converted){
  if(target===null)return 'original';
  if(native)return 'identity';
  return converted?'converted':'rate_unavailable';
}

function evidenceRow(row,target,missing){
  const date=row.occurredAt.slice(0,10),amount=Number(row.signedMinorUnits);
  const converted=target==='CAD'&&row.currency==='CNY'&&!missing;
  const native=target===row.currency;
  const reason=conversionReason(target,native,converted);
  const convertedAmounts={original:null,identity:amount,converted:Math.round(amount*19/100),rate_unavailable:null};
  return {id:row.id,accountId:row.accountId,merchant:row.merchant,category:row.category,kind:row.kind,status:row.status,
    date,source:row.sourceLabel,revision:row.editRevision??0,annotationRevision:row.revision,currency:row.currency,
    spendingMinorUnits:amount,sourceMinorUnits:Number(row.sourceAmountMinor),requestedDate:date,reason,
    effectiveDate:converted?date:null,snapshotDigest:converted?'a'.repeat(64):null,
    convertedMinorUnits:convertedAmounts[reason]};
}

function aggregate(rows,key){
  const sum=status=>rows.filter(row=>row.status===status).reduce((a,row)=>a+row[key],0);
  return {confirmedCount:rows.filter(row=>row.status==='confirmed').length,confirmedMinorUnits:sum('confirmed'),
    provisionalCount:rows.filter(row=>row.status==='provisional').length,provisionalMinorUnits:sum('provisional')};
}
function byDay(rows,key){
  return [...new Set(rows.map(row=>row.date))].map(date=>({date,...aggregate(rows.filter(row=>row.date===date),key)}));
}

function eligible(row,query){
  if(!['expense','fee','refund'].includes(row.kind))return false;
  if(['category','currency'].some(field=>query[field]&&query[field]!==row[field]))return false;
  const date=row.occurredAt.slice(0,10);
  if(date<query.startDate||date>query.endDate)return false;
  if(row.status==='confirmed')return true;
  return query.includeProvisional&&row.status==='provisional';
}
function coverageLabel(reportingCurrency,coveredCount,total){
  if(!reportingCurrency)return 'original';
  if(coveredCount===total)return 'complete';
  return coveredCount?'partial':'unavailable';
}
export function homeReport(seed,query,owner=homeOwner){
  const {startDate:from,endDate:to,includeProvisional,reportingCurrency,timeZone,category=null,currency=null}=query;
  const rows=seed.transactions.filter(row=>eligible(row,query))
    .map(row=>evidenceRow(row,reportingCurrency,seed.missing));
  const covered=rows.filter(row=>row.convertedMinorUnits!==null);
  const coverage=coverageLabel(reportingCurrency,covered.length,rows.length);
  const currencies=[...new Set(rows.map(row=>row.currency))];
  const source=unit=>rows.filter(row=>row.currency===unit);
  const common={ledgerId:owner.ledgerId,from,to,timeZone,timeBasis:'accounting_date',reportingCurrency};
  const scope={...common,ownerId:owner.userId,accountIds:['everyday'],lens:includeProvisional?'with_provisional':'confirmed',
    filters:{category,currency},transferPolicy:'exclude',coverage,revision:'fixture-'+from+'-'+to+'-'+coverage};
  if(seed.id==='comparison-discovery')scope.revision+='-'+rows.length;
  return {...common,scope,rows,includeProvisional,reviewCount:0,excludedCount:0,sourceCoverage:{manual:rows.length},
    currencyTotals:currencies.map(currency=>({currency,...aggregate(source(currency),'spendingMinorUnits')})),
    dailyTotals:currencies.flatMap(currency=>byDay(source(currency),'spendingMinorUnits').map(day=>({...day,currency}))),
    convertedTotals:reportingCurrency?aggregate(covered,'convertedMinorUnits'):null,
    convertedDailyTotals:byDay(covered,'convertedMinorUnits'),
    fx:{provider:'frankfurter',complete:['complete','original'].includes(coverage),
      unavailableSourceCurrencies:currencies.filter(unit=>source(unit).some(row=>row.reason==='rate_unavailable')),
      lockedDateCount:covered.filter(row=>row.reason==='converted').length,
      observedDateRange:{earliest:null,latest:null},chineseBankBand:null}};
}
