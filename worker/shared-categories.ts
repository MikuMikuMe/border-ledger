import type {HousekeepingProposal,ReviewPayment} from '../shared/housekeeping';
import {categoryDigest} from './category-identities';
import {activeCategories,eligibleRows,groupBy,type Evidence} from './housekeeping-evidence';
import {merchantKey} from './merchant-aliases';

type Active=ReturnType<typeof activeCategories>;
const samePayment=(row:ReviewPayment)=>JSON.stringify([merchantKey(row.merchant),row.currency,row.amountMinor]);

function usable(rows:ReviewPayment[],active:Active) {
  const names=new Set(rows.map(row=>row.category));
  if(names.size<2) return [];
  return [...names].filter(name=>name!=='Uncategorized' && active.has(name));
}

/** Equal payments to one shop under several categories: one suggestion for each category they could share. */
export async function sharedCategories({facts,tree}:Evidence) {
  const active=activeCategories(tree),rejected=new Set(facts.rejections);
  const offered:HousekeepingProposal[]=[];
  for(const [key,rows] of groupBy(eligibleRows(facts),samePayment)){
    const choices=await Promise.all(usable(rows,active).map(async(category):Promise<HousekeepingProposal>=>({
      id:await categoryDigest(['shared_category',key,active.get(category)]),kind:'category',reason:'previous_correction',
      selected:false,category,categoryId:active.get(category)!,rows:rows.filter(row=>row.category!==category),
    })));
    // “Keep both” answers the question for every category of this payment.
    if(choices.some(choice=>rejected.has(choice.id))) continue;
    offered.push(...choices.filter(choice=>choice.rows.length<=32));
  }
  return offered;
}
