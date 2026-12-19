import assert from 'node:assert/strict';

export function countMethods(services,log){
  function wrap(name,read){
    return function(...args){
      log('PX_QA_METHOD '+name);
      return read.apply(this,args);
    };
  }
  for(const [port,service] of Object.entries(services)){
    for(const [name,read] of Object.entries(service)){
      if(typeof read==='function'&&/^(read|get|refresh|execute|list|load)/.test(name)){
        service[name]=wrap(port+'.'+name,read);
      }
    }
  }
}

export function delayReplies(services,log,pause=ms=>new Promise(done=>setTimeout(done,ms))){
  async function wait(reply,ms){
    log('PX_QA_HOLD start');
    await pause(ms);
    log('PX_QA_HOLD end');
    return reply;
  }
  const snapshot=services.Ledger.refreshSnapshot;
  const transactions=services.Ledger.readTransactions;
  let loaded=false;
  services.Ledger.readTransactions=async function(...args){
    const page=await transactions.apply(this,args);
    loaded=true;
    return page;
  };
  services.Ledger.refreshSnapshot=function(...args){
    const reply=snapshot.apply(this,args);
    return loaded?wait(reply,60000):reply;
  };
  const execute=services.Analysis.executePulse;
  services.Analysis.executePulse=function(body){
    const request=JSON.parse(body);
    const reply=execute.call(this,body);
    return request.operation==='confirm'&&request.change?.tool==='web_search'?wait(reply,30000):reply;
  };
}

export function decorate(bundle,hold){
  assert.equal(typeof hold,'boolean');
  const marker='    initializeServices(data);\n  }\n  function initializeServices(data) {';
  const pieces=bundle.split(marker);
  assert.equal(pieces.length,2,'Unexpected QA initialization boundary');
  const ports='{Ledger,Analysis,Budget,Files,Accounts,Review,Wealth,CaptureDevices,Recurring,Preferences}';
  const body=['    initializeServices(data);',"    if(data.id.startsWith('comparison-')){",
    '      const services='+ports+';',
    '      ('+countMethods+')(services, console.info);',
    hold?'      ('+delayReplies+')(services, console.info);':'',
    '    }','  }','  function initializeServices(data) {'];
  return pieces.join(body.join('\n'));
}
