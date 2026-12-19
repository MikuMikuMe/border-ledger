const journals=new WeakMap();

function payment(id,merchant,amountMinor,category){
  return {id,merchant,originalMerchant:merchant,date:'2026-12-12',accountId:'Everyday',source:'statement',amountMinor,
    currency:'CAD',category,revision:0,annotationRevision:0};
}
const examples=[
  {id:'a'.repeat(64),selected:false,kind:'alias',canonical:'Metro',alias:'Metro Inc',reason:'same_account_currency_category',
    rows:[payment('a','Metro',-3000,'Groceries'),payment('b','Metro Inc',-5000,'Groceries')]},
  {id:'b'.repeat(64),selected:false,kind:'category',categoryId:'skin',category:'Skin Care',reason:'previous_correction',
    rows:[payment('s','Sephora',-3300,'Uncategorized')]},
  {id:'c'.repeat(64),selected:false,kind:'duplicate',manualId:'m',bankId:'p',reason:'same_payment_details',
    rows:[{...payment('m','Bookshop',-750,'Books'),source:'manual'},payment('p','Bookshop',-750,'Books')]},
];

function preview(journal,choice){
  const prior=journal.history.find(item=>item.operationId===choice.operationId);
  const offer=prior?.disclosure.proposal??examples.find(item=>item.id===choice.proposalId);
  const proposal=choice.reverse?{...offer,canonical:offer.alias,alias:offer.canonical}:offer;
  const nonce='00000000-0000-4000-8000-'+String(++journal.sequence).padStart(12,'0');
  const proof={nonce,previewHash:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+300};
  const budget={currency:'CAD',mode:'tracking',currencyCovered:true,revision:1,
    spendingDeltaMinor:choice.decision==='link'?-750:prior?.disclosure.choice.decision==='link'?750:0};
  const disclosure={proposal,choice,revision:'probe',userId:'owner',ledgerId:'personal',budget,reportingTimezone:'America/Toronto'};
  journal.preview={proof,disclosure};
  return journal.preview;
}

function checkedDecision(journal,{choice,consent,proof}){
  const {disclosure,proof:expected}=journal.preview;
  if(!consent||proof.nonce!==expected.nonce)throw Error('Invalid preview');
  if(JSON.stringify(choice)!==JSON.stringify(disclosure.choice))throw Error('Invalid decision');
  return disclosure;
}

function apply(journal,request,missing){
  const disclosure=checkedDecision(journal,request);
  const {choice,proof}=request;
  if(missing)throw Object.assign(Error('Preview changed'),{code:'revision_conflict'});
  const appliedAt=Math.floor(Date.now()/1000);
  if(choice.decision==='undo'){
    journal.history.find(item=>item.operationId===choice.operationId).undoneAt=appliedAt;
    return {operationId:choice.operationId,undone:true};
  }
  journal.history.unshift({operationId:proof.nonce,appliedAt,undoneAt:null,disclosure});
  return {operationId:proof.nonce,undone:false};
}

export async function housekeepingProbe(body,seed){
  const journal=journals.get(seed)??{history:[],sequence:0};
  journals.set(seed,journal);
  const {version,operation,action}=body;
  const reply=data=>JSON.stringify({version,operation,action,...data});
  switch(action){
    case 'list':return reply({proposals:examples.filter(item=>!journal.history.some(row=>!row.undoneAt&&row.disclosure.proposal.id===item.id))});
    case 'history':return reply({history:journal.history});
    case 'preview':return reply(preview(journal,body.choice));
    case 'apply':return reply(apply(journal,body,seed.missing));
    default:throw Error('Unknown action');
  }
}
