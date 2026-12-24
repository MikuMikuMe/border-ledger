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
const digest=value=>{const text=JSON.stringify(value),part=i=>{let h=(2166136261^Math.imul(i+1,16777619))>>>0;for(const char of text)h=Math.imul(h^char.charCodeAt(0),16777619)>>>0;return (h^text.length^Math.imul(i+1,0x9e3779b1))>>>0;};return Array.from({length:8},(_,i)=>part(i).toString(16).padStart(8,'0')).join('');};
const payKey=row=>JSON.stringify([row.merchant.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US'),row.currency,row.amountMinor]);
function rejectedKeys(journal){
  return new Set(journal.history.filter(item=>!item.undoneAt&&item.disclosure.choice.decision==='keep_separate').map(item=>payKey(item.disclosure.proposal.rows[0])));
}
function confirmedExpense(row){
  if(row.status!=='confirmed')return false;
  if(row.kind!=='expense')return false;
  return Boolean(row.merchant?.trim());
}
function toPayment(row){
  return {id:row.id,merchant:row.merchant,originalMerchant:row.merchant,date:row.occurredAt.slice(0,10),accountId:row.accountId,source:row.sourceLabel,amountMinor:-Number(row.signedMinorUnits),currency:row.currency,category:row.category,revision:row.editRevision??0,annotationRevision:0};
}
function groupPayments(journal){
  const groups=new Map();
  for(const row of (journal.seed.transactions??[]).filter(confirmedExpense)){
    const item=toPayment(row);
    const key=payKey(item);groups.set(key,[...(groups.get(key)??[]),item]);
  }
  return groups;
}
function categoryOffer(key,category,rows){
  const categoryId=digest(['category',category]);
  return {id:digest(['shared_category',key,categoryId]),kind:'category',reason:'previous_correction',selected:false,category,categoryId,rows:rows.filter(row=>row.category!==category)};
}
function offersForGroup(key,rows,rejected){
  if(rejected.has(key))return [];
  const names=[...new Set(rows.map(row=>row.category))].filter(name=>name!=='Uncategorized');
  if(names.length<2)return [];
  return names.map(category=>categoryOffer(key,category,rows));
}
function moves(journal){
  const rejected=rejectedKeys(journal),offers=[];
  for(const [key,rows] of groupPayments(journal))offers.push(...offersForGroup(key,rows,rejected));
  return offers;
}
const refile=(seed,proposal,undo)=>{for(const row of proposal.rows){const saved=seed.transactions?.find(item=>item.id===row.id);if(saved)saved.category=undo?row.category:proposal.category;}};

function previewOne(journal,{proposal,choice,prior}){
  const budget={currency:'CAD',mode:'tracking',currencyCovered:true,revision:1,
    spendingDeltaMinor:choice.decision==='link'?-750:prior?.disclosure.choice.decision==='link'?750:0};
  return {proposal,choice,revision:'probe',userId:'owner',ledgerId:'personal',budget,reportingTimezone:'America/Toronto'};
}

function preview(journal,choice){
  const nonce='00000000-0000-4000-8000-'+String(++journal.sequence).padStart(12,'0');
  const proof={nonce,previewHash:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+300};
  if(choice.decision==='selected_many'){
    const disclosures=choice.proposalIds.map(proposalId=>{
      const proposal=examples.find(item=>item.id===proposalId);
      const single={decision:proposal.kind==='duplicate'?'link':'selected',proposalId};
      return previewOne(journal,{proposal,choice:single});
    });
    journal.preview={proof,disclosure:disclosures[0],disclosures,choice};
    return journal.preview;
  }
  if(choice.decision==='undo_many'){
    const disclosures=choice.operationIds.map(operationId=>{
      const prior=journal.history.find(item=>item.operationId===operationId);
      return previewOne(journal,{proposal:prior.disclosure.proposal,choice:prior.disclosure.choice,prior});
    });
    journal.preview={proof,disclosure:disclosures[0],disclosures,choice};
    return journal.preview;
  }
  const prior=journal.history.find(item=>item.operationId===choice.operationId);
  const offer=prior?.disclosure.proposal??[...examples,...moves(journal)].find(item=>item.id===choice.proposalId);
  const proposal=choice.reverse?{...offer,canonical:offer.alias,alias:offer.canonical}:offer;
  const disclosure=previewOne(journal,{proposal,choice,prior});
  journal.preview={proof,disclosure,choice};
  return journal.preview;
}

function checkedDecision(journal,{choice,consent,proof}){
  const {disclosure,disclosures,choice:previewChoice,proof:expected}=journal.preview;
  if(!consent||proof.nonce!==expected.nonce)throw Error('Invalid preview');
  if(JSON.stringify(choice)!==JSON.stringify(previewChoice??disclosure.choice))throw Error('Invalid decision');
  return journal.preview;
}

function manyIds(journal,proofNonce,proposalIds){
  return proposalIds.map((proposalId,index)=>`00000000-0000-4000-8000-${String(9000+index).padStart(12,'0')}`);
}

function appliedReply(proofNonce,undone,extra){
  return {version:1,operation:'housekeeping',action:'apply',operationId:proofNonce,undone,...extra};
}
function applyUndoMany(journal,{choice,proof,appliedAt}){
  for(const operationId of choice.operationIds)journal.history.find(item=>item.operationId===operationId).undoneAt=appliedAt;
  return appliedReply(proof.nonce,true,{operationIds:[...choice.operationIds]});
}
function applyMany(journal,{choice,proof,preview,appliedAt}){
  const ids=manyIds(journal,proof.nonce,choice.proposalIds);
  preview.disclosures.forEach((disclosure,index)=>{
    journal.history.unshift({operationId:ids[index],appliedAt,undoneAt:null,disclosure});
  });
  return appliedReply(proof.nonce,false,{operationIds:ids});
}
function isSelectedCategory(choice,proposal){
  if(choice.decision!=='selected')return false;
  return proposal.kind==='category';
}
function applyUndo(journal,{choice,appliedAt}){
  const prior=journal.history.find(item=>item.operationId===choice.operationId);
  if(isSelectedCategory(prior.disclosure.choice,prior.disclosure.proposal))refile(journal.seed,prior.disclosure.proposal,true);
  prior.undoneAt=appliedAt;
  return {operationId:choice.operationId,undone:true};
}
function applySingle(journal,{choice,proof,preview,appliedAt}){
  const {disclosure}=preview;
  if(isSelectedCategory(choice,disclosure.proposal))refile(journal.seed,disclosure.proposal,false);
  journal.history.unshift({operationId:proof.nonce,appliedAt,undoneAt:null,disclosure});
  return {operationId:proof.nonce,undone:false};
}
const MANY_APPLIERS={'undo_many':applyUndoMany,'selected_many':applyMany};
function apply(journal,request,missing){
  const preview=checkedDecision(journal,request);
  const {choice,proof}=request;
  if(missing)throw Object.assign(Error('Preview changed'),{code:'revision_conflict'});
  const appliedAt=Math.floor(Date.now()/1000);
  const context={choice,proof,preview,appliedAt};
  const manyApplier=MANY_APPLIERS[choice.decision];
  if(manyApplier)return manyApplier(journal,context);
  if(choice.decision==='undo')return applyUndo(journal,context);
  return applySingle(journal,context);
}

export async function housekeepingProbe(body,seed){
  const journal=journals.get(seed)??{history:[],sequence:0,seed};
  journals.set(seed,journal);
  const {version,operation,action}=body;
  const reply=data=>JSON.stringify({version,operation,action,...data});
  switch(action){
    case 'list':return reply({proposals:body.moves?moves(journal):examples.filter(item=>!journal.history.some(row=>!row.undoneAt&&row.disclosure.proposal.id===item.id))});
    case 'history':return reply({history:journal.history});
    case 'preview':return reply(preview(journal,body.choice));
    case 'apply':return reply(apply(journal,body,seed.missing));
    default:throw Error('Unknown action');
  }
}
