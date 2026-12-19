export function wealthProbe({missing}, complete) {
  const accountId='portfolio', instrument={exchange:'TSX',ticker:'SHOP',type:'stock',currency:'CAD'};
  const prices=[8500,9200,10400,10100,11500,10800,12000];
  const valuations=prices.map((priceMinor,i)=>({
    accountId,instrument,id:'close-'+i,source:'manual',priceMinor,asOf:'2026-12-'+String(i+8).padStart(2,'0'),
  }));
  const history=valuations.map(({asOf,priceMinor})=>({date:asOf,totals:{CAD:50000+priceMinor*2.5},complete:true}));
  const last=valuations.at(-1);
  if(missing) history.push({date:'2026-12-15',totals:{CAD:80000},complete:false});
  const snapshot={
    asOf:history.at(-1).date, revision:1, totalByCurrency:history.at(-1).totals, history,
    accounts:[{id:accountId,name:'Maple brokerage',kind:'brokerage',currency:'CAD',mode:'holdings'}],
    cash:[{accountId,currency:'CAD',amountMinor:50000}],
    positions:[{accountId,instrument,quantity:'2.5',valuation:last,marketValueMinor:30000,
      basisKnown:!missing,costBasisMinor:missing?null:20000,realizedGainMinor:0,unrealizedGainMinor:missing?null:10000}],
    stale:missing,missingData:missing?['account:home']:[],
  };
  if(missing)snapshot.accounts.push({id:'home',name:'Home',kind:'manual_asset',currency:'CAD',mode:'aggregate'});
  const preview={previewId:'portfolio-file',revision:1,headers:['record_type','account_id','as_of','price_minor'],
    rows:[{rowIndex:0,rowId:'valuation',recordType:'valuation',error:missing?'Invalid price':null,
      record:{valuation:{accountId,asOf:'2026-12-15',instrument,priceMinor:missing?null:12050}}}]};
  return {
    readSnapshot:async()=>JSON.stringify(snapshot),readValuations:async()=>JSON.stringify({valuations}),
    startCsvImport:async id=>complete(id,'wealth_csv-preview'),readCsvPreview:async()=>JSON.stringify(preview),
  };
}
