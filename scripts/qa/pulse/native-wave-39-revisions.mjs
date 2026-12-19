import assert from 'node:assert/strict';

// Serialized into the synthetic comparison host only. The original read still determines scope and access.
export function installRevisions(services){
  function revise(port,key,change){
    const read=port[key];
    let count=0;
    port[key]=async function(...args){
      const original=await read.apply(this,args);
      if(key==='execute'&&args[0]!=='settings')return original;
      const text=typeof original==='string';
      const copy=JSON.parse(text?original:JSON.stringify(original));
      change(copy,++count);
      return text?JSON.stringify(copy):copy;
    };
  }
  revise(services.Review,'readAlerts',({items},n)=>{
    items[0].sourceEvidence.merchant='Sephora R'+n;
    items[0].revision+=n;
  });
  revise(services.Accounts,'readAccounts',({accounts},n)=>{accounts[0].name='Everyday CAD R'+n;});
  revise(services.Ledger,'readCategories',(tree,n)=>{
    tree.treeVersion='revised-'+n;
    for(const row of tree.categories){
      if(row.name==='Rent')row.name='Rent R'+n;
      if(row.parent==='Rent')row.parent='Rent R'+n;
    }
  });
  revise(services.Budget,'readSettings',({settings},n)=>{settings.revision=n;});
  revise(services.Budget,'readModeView',({settings,summary,balances},n)=>{
    settings.revision=n;
    summary.cashMinor+=n;
    summary.unassignedMinor+=n;
    balances[0].sourceMinor+=n;
    balances[0].amountMinor+=n;
  });
  revise(services.Wealth,'readSnapshot',(snapshot,n)=>{
    snapshot.revision+=n;
    snapshot.cash[0].amountMinor+=n;
    snapshot.totalByCurrency.CAD+=n;
    snapshot.history[snapshot.history.length-1].totals.CAD+=n;
  });
  revise(services.Files,'readImportRows',({items},n)=>{items[0].merchant='Maple Cafe R'+n;});
  revise(services.Analysis,'execute',(settings,n)=>{settings.detailedTransactions=n%2===0;});
  revise(services.Preferences,'getSnapshot',(display,n)=>{display.appearanceMode=['System','Light','Dark'][(n-1)%3];});
  revise(services.CaptureDevices,'getRuntimeHealth',(health,n)=>{
    health.pendingCount+=n;
    health.storedIntakeCount+=n;
  });
  revise(services.CaptureDevices,'readDevices',(devices,n)=>{devices[0].name='My phone R'+n;});
}

export function withRevisions(source){
  const marker="    if(data.id.startsWith('comparison-')){\n"+
    '      const services={Ledger,Analysis,Budget,Files,Accounts,Review,Wealth,CaptureDevices,Recurring,Preferences};';
  const parts=source.split(marker);
  assert.equal(parts.length,2,'Expected exactly one decorated comparison fixture');
  assert(parts[0].endsWith('    initializeServices(data);\n'));
  assert(parts[1].startsWith('\n      (function countMethods('));
  return parts.join(marker+'\n      ('+installRevisions+')(services);');
}

const stages=(initial,pull,menu)=>({initial,pull,menu});
const named=name=>stages(...[1,2,3].map(n=>new RegExp(name+' R'+n+'\\b')));
const restricted=/Allow transaction details in provider settings/;
const allowed=/^(?![\s\S]*Allow transaction details in provider settings)[\s\S]*Review AI request/;
const sequential=pattern=>stages(pattern,pattern,pattern);
export const expected={
  review:named('Sephora'),
  budget:stages(/3,500\.01/,/3,500\.02/,/3,500\.03/),
  accounts:sequential(/\bEveryday CAD R(\d+)\b/),
  wealth:stages(/800\.01/,/800\.02/,/800\.03/),
  categories:sequential(/\bRent R(\d+)\b/),
  'ask-your-ledger':stages(restricted,allowed,restricted),
  'import-and-export':named('Maple Cafe'),
  settings:stages(/Appearance · System/,/Appearance · Light/,/Appearance · Dark/),
  'notification-capture':sequential(/Waiting to upload · (\d+)\b/),
  'connected-devices':sequential(/My phone R(\d+)\b/),
};

function observed(xml,pattern,description){
  const values=new Set(Array.from(xml.matchAll(new RegExp(pattern,'g')),match=>match[1]?Number(match[1]):pattern.source));
  assert.equal(values.size,1,'Missing or conflicting '+description);
  return [...values][0];
}

export function verifyRevision(route,xml){
  assert(Object.hasOwn(expected,route),'Unrecognized revision route');
  const matches={};
  for(const [step,pattern] of Object.entries(expected[route])){
    matches[step]=observed(xml[step],pattern,step+' revision on '+route);
    const conflicting=Object.values(expected[route]).some(other=>other.source!==pattern.source&&other.test(xml[step]));
    assert(!conflicting,'Another revision still visible on '+route+' at '+step);
  }
  if(typeof matches.initial==='number'){
    // Spending, Budget and Settings can read these ports before the route opens.
    assert.equal(matches.pull,matches.initial+1);
    assert.equal(matches.menu,matches.pull+1);
  }
  return matches;
}
