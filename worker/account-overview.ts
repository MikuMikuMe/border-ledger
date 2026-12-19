import type {D1Database} from './db-types';
import type {LedgerContext} from './tenant-context';
import {readLunchFlowBalances} from './lunchflow-balance-store';
import type {CurrencyCode} from '../src/domain/currencies';

interface AccountRow {
  id:string; name:string; institution:string; kind:string; status:string; currency:CurrencyCode;
  balanceMinor?:string; balanceObservedAt?:string; balanceStale?:boolean;
  last_synced_at:string|null; currencies_json:string; plaid_item_id:string|null; provider:string|null;
}

export async function readAccountOverview(db:D1Database,owner:LedgerContext,page?:{cursor?:string;limit:number}){
  const order=page?'AND a.id > ? ORDER BY a.id LIMIT ?':'ORDER BY a.institution, a.name';
  const values=page?[page.cursor??'',page.limit]:[];
  const rows=await db.prepare(`SELECT a.id,a.name,a.institution,a.currency,a.currency_mode,a.kind,a.ledger_id,
    CASE WHEN l.enabled=0 THEN 'import_only'
      WHEN l.last_error IS NOT NULL OR s.last_error IS NOT NULL OR s.lifecycle='disconnecting' THEN 'needs_attention'
      ELSE a.status END AS status,
    COALESCE(s.last_success_at,a.last_synced_at) AS last_synced_at,
    (SELECT json_group_array(currency) FROM account_currencies WHERE ledger_id=a.ledger_id AND account_id=a.id) AS currencies_json,
    p.item_id AS plaid_item_id,
    CASE WHEN l.account_id IS NOT NULL THEN 'lunchflow' WHEN p.item_id IS NOT NULL THEN 'plaid' END AS provider
    FROM accounts a
    LEFT JOIN lunchflow_accounts l ON l.ledger_id=a.ledger_id AND l.account_id=a.id
    LEFT JOIN plaid_accounts p ON p.ledger_id=a.ledger_id AND p.account_id=a.id
    LEFT JOIN sync_state s ON s.ledger_id=a.ledger_id AND s.connection_id='plaid:'||p.item_id
    WHERE a.ledger_id=? ${order}`).bind(owner.ledgerId,...values).all<AccountRow>();
  const balances=new Map((await readLunchFlowBalances(db,owner)).map(row=>[row.accountId,row]));
  return rows.results.map(row=>{
    const balance=balances.get(row.id);
    if(balance?.currency!==row.currency)return row;
    return {...row,balanceMinor:String(balance.amountMinor),balanceObservedAt:balance.observedAt,balanceStale:Boolean(balance.stale)};
  });
}

export function mobileAccount(row:AccountRow){
  const currencies:string[]=JSON.parse(row.currencies_json);
  return {id:row.id,name:row.name,institution:row.institution,kind:row.kind,status:row.status,
    defaultCurrency:row.currency,allowedCurrencies:currencies.length?currencies:[row.currency],lastSyncedAt:row.last_synced_at,
    ...('balanceMinor' in row?{balanceMinor:row.balanceMinor,balanceObservedAt:row.balanceObservedAt,balanceStale:row.balanceStale}:{})};
}
