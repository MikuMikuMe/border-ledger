import {analysisInputError} from './ai-input-error';
import type {D1Database} from './db-types';
import {assertFinancialAuthority,type FinancialContext,financialAuthorityPredicate} from './financial-authority';

export type MerchantAlias = {alias:string;canonical:string;source:'user'|'ai'};
export type MerchantAliasInput = {alias:string;canonical:string;source?:'user'|'ai'};
export type MerchantNameCount = {merchant:string;count?:number};
export type MerchantAliasSuggestion = {alias:string;canonical:string;confidence:'high';reason:'legal_suffix'};

export function normalizeMerchantName(value:string):string {
  return value.normalize('NFKC').trim().replace(/\s+/g,' ');
}

export function merchantKey(value:string):string {
  return normalizeMerchantName(value).toLocaleLowerCase('en-US');
}

const legalSuffixes=new Set(['inc','inc.','incorporated','ltd','ltd.','limited','llc','corp','corp.','corporation','co','co.','company']);

function comparisonKey(value:string):string {
  const tokens=merchantKey(value).split(' ');
  while(tokens.length>1&&legalSuffixes.has(tokens.at(-1)!))tokens.pop();
  return tokens.join(' ');
}

function groupedMerchantNames(names:readonly MerchantNameCount[]) {
  const groups=new Map<string,MerchantNameCount[]>();
  for(const item of names) {
    const merchant=normalizeMerchantName(item.merchant);
    if(!merchant)continue;
    const key=comparisonKey(merchant);
    const group=groups.get(key)??[];
    if(!group.some(row=>merchantKey(row.merchant)===merchantKey(merchant)))group.push({...item,merchant});
    groups.set(key,group);
  }
  return groups;
}

function suggestionsForGroup(group:readonly MerchantNameCount[]):MerchantAliasSuggestion[] {
  if(group.length<2)return [];
  const canonical=[...group].sort((a,b)=>a.merchant.length-b.merchant.length||(b.count??0)-(a.count??0)||a.merchant.localeCompare(b.merchant))[0].merchant;
  return group.filter(item=>merchantKey(item.merchant)!==merchantKey(canonical)).map(item=>({alias:item.merchant,canonical,confidence:'high' as const,reason:'legal_suffix' as const}));
}

export function suggestMerchantAliases(names:readonly MerchantNameCount[]):MerchantAliasSuggestion[] {
  const suggestions=[...groupedMerchantNames(names).values()].flatMap(suggestionsForGroup);
  return suggestions.sort((a,b)=>a.alias.localeCompare(b.alias));
}

function checkedName(value:unknown,label:string):string {
  if(typeof value!=='string')throw new RangeError(`${label} is required`);
  const name=normalizeMerchantName(value);
  if(name.length<1 || name.length>120)throw new RangeError(`Invalid merchant ${label}`);
  return name;
}

function checkedAliasInput(input:MerchantAliasInput) {
  const alias=checkedName(input.alias,'alias');
  const canonical=checkedName(input.canonical,'canonical');
  if(merchantKey(alias)===merchantKey(canonical))throw analysisInputError('Choose two different merchant names.');
  const source=input.source??'user';
  if(source!=='user'&&source!=='ai')throw analysisInputError('Invalid request body');
  return {alias,canonical,source};
}

export function resolveMerchantName(name:string,aliases:ReadonlyMap<string,string>):string {
  const display=normalizeMerchantName(name);
  return aliases.get(display.toLocaleLowerCase('en-US'))??display;
}

export function applyMerchantAliases<T extends {merchant:string}>(rows:readonly T[],aliases:ReadonlyMap<string,string>):T[] {
  return rows.map(row=>({...row,merchant:resolveMerchantName(row.merchant,aliases)}));
}

export async function readMerchantAliases(db:D1Database,context:FinancialContext):Promise<Map<string,string>> {
  await assertFinancialAuthority(db,context,'ledger:read');
  const rows=await db.prepare('SELECT alias,canonical FROM merchant_aliases WHERE ledger_id=? ORDER BY alias').bind(context.ledgerId).all<{alias:string;canonical:string}>();
  return new Map(rows.results.map(row=>[merchantKey(row.alias),normalizeMerchantName(row.canonical)]));
}

export async function listMerchantAliases(db:D1Database,context:FinancialContext):Promise<MerchantAlias[]> {
  await assertFinancialAuthority(db,context,'ledger:read');
  const rows=await db.prepare('SELECT alias,canonical,source FROM merchant_aliases WHERE ledger_id=? ORDER BY alias').bind(context.ledgerId).all<{alias:string;canonical:string;source:'user'|'ai'}>();
  return rows.results;
}

export async function saveMerchantAlias(db:D1Database,context:FinancialContext,input:MerchantAliasInput) {
  const {alias,canonical,source}=checkedAliasInput(input);
  const authority=financialAuthorityPredicate(context,'preferences:write');
  const result=await db.prepare(`INSERT INTO merchant_aliases(ledger_id,alias_key,alias,canonical_key,canonical,source)
    SELECT ?,?,?,?,?,? WHERE ${authority.sql}
    AND NOT EXISTS (SELECT 1 FROM merchant_aliases WHERE ledger_id=? AND (alias_key=? OR canonical_key=?))
    ON CONFLICT(ledger_id,alias_key) DO NOTHING`)
    .bind(context.ledgerId,merchantKey(alias),alias,merchantKey(canonical),canonical,source,...authority.bindings,context.ledgerId,merchantKey(canonical),merchantKey(alias)).run();
  if(result.meta?.changes!==1)throw analysisInputError('Merchant grouping changed. Reload and try again.');
}

export async function removeMerchantAlias(db:D1Database,context:FinancialContext,input:MerchantAliasInput) {
  const {alias,canonical}=checkedAliasInput(input);
  const authority=financialAuthorityPredicate(context,'preferences:write');
  const result=await db.prepare(`DELETE FROM merchant_aliases WHERE ledger_id=? AND alias_key=? AND canonical=? AND ${authority.sql}`)
    .bind(context.ledgerId,merchantKey(alias),canonical,...authority.bindings).run();
  if(result.meta?.changes!==1)throw analysisInputError('Merchant grouping changed. Reload and try again.');
}
