import type {HousekeepingProposal, ReviewPayment} from '../shared/housekeeping';
import {analysisInputError} from './ai-input-error';
import type {Route} from './ai-http-common';
import {categoryDigest} from './category-identities';
import {listCategoryTree,type CategoryTree} from './category-store';
import {merchantKey,suggestMerchantAliases} from './merchant-aliases';
import {reviewStateGuard} from './review-publication';

type Match={manualId:string;bankId:string;decision:string;revision:number};
type Alias={alias:string;canonical:string;created:string};
type Facts={
  payments:ReviewPayment[];editedIds:string[];excludedNames:string[];matches:Match[];aliases:Alias[];rejections:string[];
  reportingTimezone:string;currency:string|null;mode:string|null;revision:number|null;startMonth:string|null;
};

// Re-evaluate exactly the same snapshot in the publication batch, including ledgers without a budget.
const snapshot=`SELECT json_object(
  'payments',json((SELECT json_group_array(json(detail)) FROM (
    SELECT json_object('id',t.id,'source',t.source,'date',t.date,'accountId',t.account_id,
      'merchant',t.merchant,'originalMerchant',raw.merchant,'amountMinor',t.amount_minor,
      'currency',t.currency,'category',t.category,'revision',t.override_revision,
      'annotationRevision',COALESCE((SELECT MAX(revision) FROM annotation_revisions a
        WHERE a.ledger_id=t.ledger_id AND a.transaction_id=t.id),0)) AS detail
    FROM effective_transactions t JOIN transactions raw ON raw.ledger_id=t.ledger_id AND raw.id=t.id
    WHERE t.ledger_id=? AND t.status='confirmed' AND t.kind='expense' AND t.source<>'alert'
      AND (? IS NULL OR t.id IN (SELECT value FROM json_each(?)))
    ORDER BY t.id LIMIT 4001))),
  'editedIds',json((SELECT json_group_array(transaction_id) FROM (
    SELECT transaction_id FROM transaction_overrides WHERE ledger_id=? AND merchant IS NOT NULL ORDER BY transaction_id))),
  'excludedNames',json((SELECT json_group_array(merchant) FROM (
    SELECT DISTINCT merchant FROM effective_transactions WHERE ledger_id=? AND
      (status<>'confirmed' OR kind<>'expense' OR source='alert') ORDER BY merchant))),
  'matches',json((SELECT json_group_array(json_object('manualId',manual_id,'bankId',bank_id,'decision',decision,'revision',revision))
    FROM (SELECT * FROM manual_transaction_matches WHERE ledger_id=? ORDER BY manual_id,bank_id))),
  'aliases',json((SELECT json_group_array(json_object('alias',alias_key,'canonical',canonical,'created',created_at))
    FROM (SELECT * FROM merchant_aliases WHERE ledger_id=? ORDER BY alias_key))),
  'rejections',json((SELECT json_group_array(json_extract(undo_json,'$.proposal.id')) FROM
    (SELECT undo_json FROM pulse_review_operations WHERE ledger_id=? AND user_id=? AND kind='keep_separate'
      AND undone_at IS NULL ORDER BY operation_id))),
  'reportingTimezone',COALESCE(l.reporting_timezone,'America/Toronto'),'currency',b.currency,
  'mode',p.preferred_mode,'revision',p.revision,'startMonth',b.start_month) AS evidence
  FROM (SELECT ? AS ledger_id) s LEFT JOIN ledger_preferences l USING(ledger_id)
  LEFT JOIN budget_settings b USING(ledger_id) LEFT JOIN budget_planning_state p USING(ledger_id)`;

export async function readEvidence({db,context}:Route,rowIds?:string[]) {
  const {ledgerId,userId}=context;
  const selected=rowIds?JSON.stringify(rowIds):null;
  const bindings=[ledgerId,selected,selected,ledgerId,ledgerId,ledgerId,ledgerId,ledgerId,userId,ledgerId];
  const raw=await db.prepare(snapshot).bind(...bindings).first<string>('evidence');
  if(!raw) throw analysisInputError('This change was not accepted. Refresh, check the details, then try again.');
  const facts:Facts=JSON.parse(raw);
  if(facts.payments.length>4000) throw analysisInputError('Too many transactions for analysis');
  const tree=await listCategoryTree(db,context);
  const revision=await categoryDigest([ledgerId,userId,raw,tree.treeVersion]);
  const guard=reviewStateGuard(db,context,`(${snapshot})=?`,[...bindings,raw]);
  return {facts,tree,revision,guard,scope:{userId,ledgerId}};
}

export type Evidence=Awaited<ReturnType<typeof readEvidence>>;

export function groupBy(rows:ReviewPayment[],key:(row:ReviewPayment)=>string) {
  const groups=new Map<string,ReviewPayment[]>();
  for(const row of rows){
    const id=key(row);
    const group=groups.get(id)??[];
    group.push(row);
    groups.set(id,group);
  }
  return groups;
}

function sameBusiness(rows:ReviewPayment[]) {
  const first=rows[0];
  if(!first.category.trim() || first.category==='Uncategorized') return false;
  const sameContext=(row:ReviewPayment)=>row.accountId===first.accountId && row.currency===first.currency && row.category===first.category;
  return rows.every(row=>sameContext(row) && row.merchant===row.originalMerchant);
}

function nameProposals(rows:ReviewPayment[],facts:Facts) {
  const proposals:HousekeepingProposal[]=[];
  const edited=new Set(facts.editedIds);
  const names=groupBy(rows,row=>merchantKey(row.merchant));
  const reserved=new Set(facts.aliases.flatMap(item=>[item.alias,merchantKey(item.canonical)]));
  const available=[...names].filter(([name])=>!reserved.has(name)).map(([,group])=>group[0]);
  for(const {alias,canonical} of suggestMerchantAliases(available)){
    const payments=[...names.get(merchantKey(canonical))??[],...names.get(merchantKey(alias))??[]];
    if(payments.length>32 || !sameBusiness(payments)) continue;
    if(payments.some(row=>edited.has(row.id))) continue;
    proposals.push({id:JSON.stringify(['alias',merchantKey(alias),merchantKey(canonical)]),kind:'alias',
      reason:'same_account_currency_category',selected:false,alias,canonical,rows:payments});
  }
  return proposals;
}

function untouched(row:ReviewPayment) {
  return row.category==='Uncategorized' && row.annotationRevision===0 && row.revision===0;
}

function acceptedCategory(payments:ReviewPayment[],active:Map<string,string|undefined>) {
  const accepted=new Set(payments.filter(row=>row.annotationRevision>0).map(row=>row.category));
  const [category]=accepted;
  const categoryId=active.get(category);
  if(accepted.size!==1 || !categoryId) return null;
  return category==='Uncategorized'?null:{category,categoryId};
}

export function activeCategories(tree:CategoryTree) {
  return new Map(tree.categories.filter(item=>!item.archived).map(item=>[item.name,item.categoryId]));
}

function categoryProposals(rows:ReviewPayment[],tree:CategoryTree) {
  const proposals:HousekeepingProposal[]=[];
  const active=activeCategories(tree);
  const groups=groupBy(rows,row=>JSON.stringify([merchantKey(row.merchant),row.accountId,row.currency]));
  for(const payments of groups.values()){
    const match=acceptedCategory(payments,active);
    if(!match) continue;
    proposals.push(...payments.filter(untouched).map((row):HousekeepingProposal=>({
      id:JSON.stringify(['category',row.id,match.categoryId]),kind:'category',
      reason:'previous_correction',selected:false,...match,rows:[row],
    })));
  }
  return proposals;
}

const bankSources=new Set(['statement','plaid','lunchflow']);
function duplicatePair(payments:ReviewPayment[]) {
  if(payments.length!==2) return null;
  const manual=payments.find(row=>row.source==='manual');
  const bank=payments.find(row=>bankSources.has(row.source));
  if(!manual || !bank) return null;
  return merchantKey(manual.merchant)===merchantKey(bank.merchant)?{manual,bank}:null;
}

function duplicateProposals(rows:ReviewPayment[],matches:Match[]) {
  const proposals:HousekeepingProposal[]=[];
  const groups=groupBy(rows,row=>JSON.stringify([merchantKey(row.originalMerchant),row.accountId,row.currency,row.amountMinor,row.date]));
  for(const payments of groups.values()){
    const pair=duplicatePair(payments);
    if(!pair) continue;
    const {manual,bank}=pair;
    if(matches.some(item=>item.manualId===manual.id && item.bankId===bank.id)) continue;
    proposals.push({id:JSON.stringify(['duplicate',manual.id,bank.id]),kind:'duplicate',
      reason:'same_payment_details',selected:false,manualId:manual.id,bankId:bank.id,rows:[manual,bank]});
  }
  return proposals;
}

function byRank(suggestionIds:string[]) {
  const ranking=new Map(suggestionIds.map((id,index)=>[id,index]));
  const rank=(id:string)=>ranking.get(id)??ranking.size;
  return (left:HousekeepingProposal,right:HousekeepingProposal)=>rank(left.id)-rank(right.id);
}

export function eligibleRows(facts:Facts) {
  const linked=new Set(facts.matches.filter(item=>item.decision==='confirmed').flatMap(item=>[item.manualId,item.bankId]));
  return facts.payments.filter(row=>!linked.has(row.id) && row.merchant.trim() && row.merchant.length<=120);
}

export async function proposals({facts,tree}:Evidence,suggestionIds:string[]=[]) {
  const rows=eligibleRows(facts);
  const offered=[...nameProposals(rows,facts),...categoryProposals(rows,tree),...duplicateProposals(rows,facts.matches)];
  const result=await Promise.all(offered.map(async row=>({...row,id:await categoryDigest(row.id)})));
  const rejected=new Set(facts.rejections);
  return result.filter(row=>!rejected.has(row.id)).sort(byRank(suggestionIds));
}
