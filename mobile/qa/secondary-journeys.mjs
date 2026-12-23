import assert from 'node:assert/strict';

const directoryLabel = value => new RegExp('^' + value + '(?:$|[, ·])', 'i');

// The caller owns the probe serial, seed, theme, UI dumps and screenshots.
export async function navigation({capture,tap,back,search,dump,matches,swipe,activity,pause,variant,routes,fresh}) {
  assert(['baseline','candidate'].includes(variant),'Pass the actual installed build variant');
  const redesigned=variant==='candidate';
  const selected=new Set(Array.isArray(routes)?routes:String(routes??'').split(',').filter(Boolean));
  const wanted=route=>!selected.size||selected.has(route);
  const gaps=[];
  const deep={swipes:8};
  async function inspect(name,marker,swipes=0) {
    await search(marker,{swipes});
    const tree=dump();
    assert(matches(tree,marker),name+' marker disappeared: '+marker);
    capture(name,tree);
  }
  async function open(name) {
    await tap(directoryLabel(name),deep);
  }
  async function directory() {
    for(let attempt=0;attempt<4;attempt++){
      if(matches(dump(),/^More(?:$|,)/i)){
        await tap(/^More(?:$|,)/i);
        if(matches(dump(),/Your ledger|^Budget(?:$|[, ·])|^Accounts(?:$|[, ·])/i))return;
        swipe(true);await pause(180);
        if(matches(dump(),/Your ledger|^Budget(?:$|[, ·])|^Accounts(?:$|[, ·])/i))return;
      }
      await back();
    }
    throw Error('Could not return to More directory');
  }
  async function attempt(route,run) {
    if(!wanted(route))return;
    try {await run();}
    catch(error){
      gaps.push(route+': '+error.message);
      console.error('Secondary journey failed:',route,error.message);
      try {capture(route+'-incomplete');} catch(captureError){gaps.push(route+' capture: '+captureError.message);}
      if(fresh)await fresh();
    }
  }
  async function visit(route,label,run) {
    await attempt(route,async()=>{
      await directory();await open(label);await run();await back();await directory();
    });
  }
  await attempt('spending',()=>inspect('spending',/Spending|Total spend/i));
  await attempt('activity',async()=>{await activity();await inspect('activity',/Search|Open activity/i,2);});
  await attempt('review',async()=>{
    await tap(/^Review(?:$|,)/i);
    await inspect('review',/Review Fixture merchant/i,3);
    await tap(/Review Fixture merchant/i,deep);
    await inspect('review-evidence',/Fixture merchant|Review evidence/i);
    await inspect('review-candidate',/Candidate transaction comparison/i,4);
    await back();
    await tap(/Review Fixture merchant/i,deep);
    await tap(/^Ignore$/i,deep);
    if(redesigned){
      await inspect('review-consequence',/Exclude this alert from spending/i,3);
      await tap(/^Confirm decision$/i,deep);
    }
    await inspect('review-empty',/No alerts to review/i,2);
  });
  await attempt('more',async()=>{await directory();capture('more');});
  await visit('budget','Budget',async()=>{
    await inspect('budget',/Available to assign|Edit envelope Rent/i,3);
    await tap(/^Edit envelope Rent/i,deep);
    await inspect('budget-detail',/Edit Rent envelope|Assignment for Rent/i,2);
    await back();
    await search(/^Edit envelope Rent/i,deep);
  });
  await visit('recurring','Recurring',async()=>{
    await inspect('recurring',/Upcoming · next 30 days|Open recurring: Example subscription/i,7);
    await tap(/^Open recurring: Example subscription/i,deep);
    await inspect('recurring-detail',/Recurring detail|Latest observed/i);
    await inspect('recurring-history',/\\d{4}-\\d{2}-\\d{2} · posted · expense|Provider transaction:.*payment_1/i,6);
    await back();
  });
  await visit('wealth','Wealth',async()=>{
    await inspect('wealth',/Net worth|As of/i,2);
    if(redesigned){
      await tap(/^CAD · 2026-10-10/i,deep);
      await inspect('wealth-valuation',/2026-10-10 · Complete observation/i,2);
    }else await inspect('wealth-history',/Net worth history list|CAD net worth history chart/i,6);
    for(let i=0;i<6;i++)swipe(true);
    await tap(/^Investments$/i,deep);
    await inspect('wealth-investments-empty',/No investment accounts yet|No holdings/i,7);
  });
  await visit('accounts','Accounts',async()=>{
    await inspect('accounts',/Open account Everyday CAD/i,3);
    await tap(/^Open account Everyday CAD/i,deep);
    await inspect('account-detail',/Account detail|Close account detail/i);
    await back();await inspect('accounts-provider',/Last synced|Fixture Bank/i,4);
  });
  await visit('analysis','AI analysis',async()=>{
    await inspect('analysis',/Spending analysis|Include transaction details|Run analysis|Configure AI/i,5);
    await tap(/^Run analysis$/i,deep);
    const consent=dump();
    if(matches(consent,/Allow AI analysis/i)){
      capture('analysis-consent',consent);
      await tap(/^Allow$/i);
    }
    await inspect('analysis-result',/What drove the increase|Eating out.*rose the most/i,8);
  });
  await visit('files','Import and export',async()=>{
    await inspect('files',/^Import preview|Select import row/i,6);
    await tap(/^Review commit of 1 selected rows/i,deep);
    await inspect('files-confirm',/Confirm selected import rows/i);
    await back();
    for(let i=0;i<5;i++)swipe(true);
    await tap(/^Export$/i,deep);
    await inspect('files-export',/Save ledger CSV|Ledger CSV export/i,4);
  });
  await visit('settings','Settings',async()=>{
    await inspect('settings',/^Appearance(?:$|[, ·])/i,3);
    if(redesigned)await tap(/^Currency and dates(?:$|[, ·])/i,deep);
    await tap(redesigned ? /^Choose currency/i : /^Choose reporting currency/i,deep);
    await search(redesigned ? /^Currency for totals$/i : /^Total spending currency$/i);
    await search(redesigned ? /^Search by currency code$/i : /^Search ISO currency$/i,{editable:true});
    capture('settings-currency');
    await back();
  });
  for(const [route,label,marker] of [
    ['capture','Notification capture',/Approved source|Consent to this capture scope|Listener access/i],
    ['devices','Connected devices',/Revoke My phone|Device details: My phone/i],
  ]){
    await attempt(route,async()=>{
      await directory();await open('Settings');await open(label);
      await inspect(route,marker,5);
      if(route==='devices'){
        await tap(/^Revoke My phone/i,deep);
        await inspect('devices-revoke',/Confirm device revocation/i);
        await tap(/^Keep device/i,deep);
        await search(/^Revoke My phone/i,deep);
      }else{
        await tap(/^Diagnostics$/i,deep);
        await inspect('capture-permissions',/App notifications:.*Blocked|Listener access:/i,4);
      }
      await back();await search(/Appearance|Capture and access/i,4);
    });
  }
  await visit('about','About Border Ledger',async()=>{await inspect('about',/Version .*build/i,2);});
  if(gaps.length)throw Error(gaps.join('\n'));
}
