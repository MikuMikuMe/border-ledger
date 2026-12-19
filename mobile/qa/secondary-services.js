import {fixtureAnalysis} from '../src/dev/BudgetFixtureActions';

const sharing={current:false};
let confirmed=false;
let sequence=0;
let aliases=[];
let preferences;
const metro={alias:'Metro Inc',canonical:'Metro'};

function probeMerchantAction(action,input){
  if(action==='merchant_suggest'){
    const suggestions=aliases.some(row=>row.alias===metro.alias)?[]:[metro];
    return {suggestions};
  }
  if(action==='merchant_update'){
    aliases=aliases.filter(row=>row.alias!==input.alias);
    if(!input.remove)aliases.push(input);
  }
  return {aliases};
}

function probeChat(input){
  const grouped=aliases.some(row=>row.alias===metro.alias&&row.canonical===metro.canonical);
  if(input.merchantPatterns!=='share'&&!input.detail)return 'Sample reply · Eating out rose by CAD 71.20.';
  if(input.messages.filter(turn=>turn.role==='user').length>1)return 'Sample reply · The two payments were CAD 30.00 and CAD 50.00.';
  return grouped?'Sample reply · Metro totaled CAD 80.00 across two payments.':'Sample reply · Metro was CAD 30.00 and Metro Inc was CAD 50.00.';
}

// Synthetic drafts need distinct ids with the same format as the native UUID port.
export function createProbeIdentifier() {
  sequence++;
  return '00000000-0000-4000-8000-'+String(sequence).padStart(12,'0');
}

function savePreferences(input){
  if(input.expectedRevision!==preferences.revision)throw new Error('Stale preferences');
  preferences={merchantSummary:input.merchantSummary,transactionDetails:input.transactionDetails,revision:preferences.revision+1};
  return preferences;
}

function requireConsent(input){
  if(!confirmed||!input.confirmed)throw new Error('Review provider sharing');
  if(input.configurationRevision!=='synthetic-revision')throw new Error('Provider changed');
}

const actions={
  settings:()=>({
    preferences,
    configurations:[{provider:'openai',model:'sample-model',revision:'synthetic-revision',sharingConfirmed:confirmed}],
    detailedTransactions:sharing.current,
  }),
  consent:()=>{confirmed=true;return {ok:true};},
  preferences:savePreferences,
  merchants:()=>({aliases}),
  merchant_update:input=>probeMerchantAction('merchant_update',input),
  merchant_suggest:input=>{
    requireConsent(input);
    return probeMerchantAction('merchant_suggest',input);
  },
  chat:input=>{
    requireConsent(input);
    return {analysis:probeChat(input),configurationRevision:'synthetic-revision',reportingCurrency:'CAD'};
  },
};

export async function probeAnalysis(action,body) {
  if(Object.hasOwn(actions,action))return JSON.stringify(actions[action](JSON.parse(body)));
  return fixtureAnalysis(sharing,action,body);
}
export function resetProbeAnalysis() {
  aliases=[];
  preferences={merchantSummary:false,transactionDetails:false,revision:1};
  sharing.current=false;
  confirmed=false;
}
