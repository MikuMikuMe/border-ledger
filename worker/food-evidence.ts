import type {FoodEvidence,FoodItem,FoodPayment} from '../shared/food-habits';
import type {D1Database} from './db-types';
import {assertFinancialAuthority,type FinancialContext} from './financial-authority';
import {notSupersededAlertTransactionPredicate} from './ledger-reports';
import {readMerchantAliases,resolveMerchantName} from './merchant-aliases';

// shortcut: the newest 5000 rows of each kind, move the counting into SQL when a ledger has more in one period.
const most=5000;
// A receipt can hang on the payment typed by hand or on the bank alert. The row the person sees is the bank's.
const shownPayment=`COALESCE((SELECT m.bank_id FROM manual_transaction_matches m WHERE m.ledger_id=r.ledger_id AND m.manual_id=r.transaction_id AND m.decision='confirmed'),
  (SELECT l.to_transaction_id FROM transaction_source_records s JOIN alert_event_links l ON l.ledger_id=s.ledger_id AND l.from_event_id=s.event_id AND l.relation='confirms' AND l.to_transaction_id IS NOT NULL
    WHERE s.ledger_id=r.ledger_id AND s.transaction_id=r.transaction_id AND s.source_kind='alert' LIMIT 1),r.transaction_id)`;

/** Everything foodHabits and foodHistory need, for one ledger and one period. Deleted payments are not in it. */
export async function readFoodEvidence(db:D1Database,context:FinancialContext,{from,to}:{from:string;to:string}):Promise<FoodEvidence> {
  await assertFinancialAuthority(db,context,'ledger:read');
  const {ledgerId}=context;
  const [items,payments,aliases]=await Promise.all([
    db.prepare(`SELECT t.id AS paymentId,t.date,t.merchant AS shop,i.name,i.kind,i.food_group AS foodGroup,i.quantity,i.unit,i.amount_minor AS amountMinor,i.currency,i.sure
      FROM payment_receipts r JOIN receipt_items i ON i.ledger_id=r.ledger_id AND i.transaction_id=r.transaction_id
      JOIN effective_transactions t ON t.ledger_id=r.ledger_id AND t.id=${shownPayment}
      WHERE r.ledger_id=? AND t.date BETWEEN ? AND ? ORDER BY t.date DESC,t.id,i.position LIMIT ${most}`).bind(ledgerId,from,to).all<Omit<FoodItem,'sure'>&{sure:number}>(),
    db.prepare(`SELECT t.id,t.date,t.merchant AS shop,t.category FROM effective_transactions t WHERE t.ledger_id=? AND t.date BETWEEN ? AND ?
      AND t.kind='expense' AND t.status IN ('confirmed','provisional') AND ${notSupersededAlertTransactionPredicate('t')} ORDER BY t.date DESC,t.id LIMIT ${most}`).bind(ledgerId,from,to).all<FoodPayment>(),
    readMerchantAliases(db,context),
  ]);
  return {items:items.results.map(item=>({...item,sure:item.sure===1,shop:resolveMerchantName(item.shop,aliases)})),
    payments:payments.results.map(payment=>({...payment,shop:resolveMerchantName(payment.shop,aliases)}))};
}
