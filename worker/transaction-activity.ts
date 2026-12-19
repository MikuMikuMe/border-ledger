import {isRecord,nonEmptyString} from './input-bounds';
import type {D1Database} from './db-types';
import {financialAuthorityPredicate,type FinancialContext} from './financial-authority';
import {notSupersededAlertTransactionPredicate} from './ledger-reports';
import {editTransaction,deleteTransaction,restoreTransaction} from './transaction-overrides';
import type messages from '../shared/i18n/native';

export const transactionErrors = {
  invalid: 'Invalid transaction.',
  id: 'Invalid transaction ID.',
  revision: 'Invalid transaction revision.',
  operation: 'Invalid transaction operation.',
  offset: 'Invalid transaction offset.',
  notFound: 'Not found',
} as const satisfies Record<string, keyof typeof messages>;

function transactionKey(value:unknown){
  if(!isRecord(value))throw new RangeError(transactionErrors.invalid);
  const body=value,id=body.transactionId;
  if(!nonEmptyString(id,160)||!id.trim())throw new RangeError(transactionErrors.id);
  return {body,id};
}

export async function originalTransaction(db:D1Database,context:FinancialContext,input:unknown){
  const {id}=transactionKey(input);
  const auth=financialAuthorityPredicate(context,'ledger:read');
  return db.prepare(`SELECT o.account_id AS accountId,o.date,o.merchant,CAST(o.amount_minor AS TEXT) AS amountMinor,
      o.currency,o.kind FROM effective_transactions t
    JOIN transactions o ON t.ledger_id=o.ledger_id AND t.id=o.id
    WHERE t.ledger_id=? AND t.id=? AND ${notSupersededAlertTransactionPredicate('t')} AND ${auth.sql}`)
    .bind(context.ledgerId,id,...auth.bindings).first();
}

export function writeTransaction(db:D1Database,context:FinancialContext,action:string,input:unknown){
  const {body,id}=transactionKey(input);
  const {expectedRevision:revision,requestId}=body;
  if(typeof revision!=='number'||typeof requestId!=='string')throw new RangeError(transactionErrors.revision);
  const target={id,revision,requestId};
  if(action==='edit')return editTransaction(db,context,target,body);
  if(action==='delete')return deleteTransaction(db,context,target);
  if(action==='restore')return restoreTransaction(db,context,target);
  throw new RangeError(transactionErrors.operation);
}
