import type {Report,Snapshot,Transaction,Stream} from '../features/finance/contracts';
export const transaction:Transaction={id:'fixture_tx',occurredAt:'2026-10-17T12:00:00Z',currency:'CAD',signedMinorUnits:'1000',merchant:'Cafe',accountLabel:'RBC',status:'confirmed',sourceLabel:'plaid',category:'Food',note:null,kind:'expense',revision:3,accountId:'fixture_account'};
export const report:Report={timeBasis:'purchase_date',currencyTotals:[{currency:'CNY',confirmedMinorUnits:'2000',provisionalMinorUnits:'0',confirmedCount:1,provisionalCount:0},{currency:'CAD',confirmedMinorUnits:'1000',provisionalMinorUnits:'250',confirmedCount:2,provisionalCount:1}],dailyTotals:[{date:'2026-10-17',currency:'CAD',confirmedMinorUnits:'1200',provisionalMinorUnits:'250'},{date:'2026-10-16',currency:'CAD',confirmedMinorUnits:'-200',provisionalMinorUnits:'0'}],reviewCount:1,excludedCount:2,from:'2026-10-01',to:'2026-10-17',includeProvisional:false,timeZone:'America/Toronto',asOf:'2026-10-17T12:00:00Z',sourceCoverage:[{source:'plaid',count:3}],reportingCurrency:null,convertedTotals:null,convertedDailyTotals:[],fx:{provider:'Frankfurter',complete:false,unavailableSourceCurrencies:['CNY'],lockedDateCount:2,earliest:'2026-10-16',latest:'2026-10-17',chineseBankBand:null}};
export const stream:Stream={id:'fixture_stream',accountId:'fixture_account',currency:'CAD',merchantName:'Example subscription',merchantEntityId:null,frequency:'monthly',sourceFrequency:null,classification:'subscription',sourceStatus:'active',isOutflow:true,firstDate:'2026-08-17',lastDate:'2026-09-17',averageAmountMinor:'1000',lastAmountMinor:'1000',predictedAmountMinor:'1000',predictedNextDate:'2026-10-17',sourceUpdatedAt:'2026-10-16T12:00:00Z',revision:4};
export const states=['empty','waiting','incomplete','stale','unavailable','error'];

const cad = report.currencyTotals[1];
const cny = report.currencyTotals[0];
const noSpending = {confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:0,provisionalCount:0};
const mixed:Report = {
  ...report, reportingCurrency:'CAD', timeBasis:'accounting_date', asOf:'2026-10-17T00:30:00Z',
  sourceCoverage:[{source:'plaid',count:3},{source:'manual',count:1},{source:'lunchflow',count:2}],
  convertedTotals:{...cad,confirmedMinorUnits:'1400',confirmedCount:3},
  convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'1400',provisionalMinorUnits:'0'}],
  fx:{
    provider:'frankfurter',complete:true,unavailableSourceCurrencies:[],lockedDateCount:2,earliest:'2026-10-16',latest:'2026-10-16',
    chineseBankBand:{eligible:true,currency:'CAD',baseMinorUnits:'400',lowerMinorUnits:'394',upperMinorUnits:'406',percentageBasisPoints:150},
  },
};

export const reportDetailFixtures:ReadonlyMap<string,Report> = new Map([
  ['report-cad',{
    ...mixed,currencyTotals:[cad],convertedTotals:cad,
    convertedDailyTotals:report.dailyTotals.map(({date,confirmedMinorUnits,provisionalMinorUnits})=>({date,confirmedMinorUnits,provisionalMinorUnits})),
    fx:{...mixed.fx,earliest:null,latest:null,chineseBankBand:null},
  }],
  ['report-mixed',mixed],
  ['report-empty',{
    ...mixed,currencyTotals:[],dailyTotals:[],convertedTotals:noSpending,convertedDailyTotals:[],reviewCount:0,excludedCount:0,sourceCoverage:[],
    fx:{...mixed.fx,lockedDateCount:0,earliest:null,latest:null,chineseBankBand:null},
  }],
  ['report-partial',{
    ...mixed,currencyTotals:[...report.currencyTotals,{...cny,currency:'USD',confirmedMinorUnits:'500'}],
    fx:{...mixed.fx,complete:false,unavailableSourceCurrencies:['USD'],latest:'2026-10-17',chineseBankBand:null},
  }],
  ['report-unavailable',{
    ...mixed,currencyTotals:[cny],dailyTotals:[],convertedTotals:noSpending,convertedDailyTotals:[],
    fx:{...mixed.fx,complete:false,unavailableSourceCurrencies:['CNY'],lockedDateCount:1,earliest:null,latest:null,chineseBankBand:null},
  }],
]);

export const reportDetailSnapshot:Snapshot = {
  schemaVersion:1,snapshotAt:'2026-10-17T00:25:00Z',timeZone:'America/Toronto',transactions:[],recurring:[],reviews:[],report:null,
  accounts:[{id:'fixture_account',displayName:'Example Bank',institution:null,instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null}],
};
