import type {D1Database} from '../../worker/db-types';

export async function seedHousekeeping(db:D1Database){
  await db.prepare("INSERT INTO accounts(id,name,institution,kind,status,currency,ledger_id) VALUES('a','Cash','Bank','chequing','connected','CAD','personal')").run();
  await db.prepare("INSERT INTO budget_settings(ledger_id,currency,start_month) VALUES('personal','CAD','2026-10')").run();
  for(const [id,merchant,amount,category,source] of [
    ['a','Metro',-3000,'Groceries','statement'],['b','Metro Inc',-5000,'Groceries','statement'],
    ['c','Metro Transit',-400,'Transit','statement'],['m','Bookshop',-750,'Books','manual'],
    ['p','Bookshop',-750,'Books','statement'],['s','Sephora',-3300,'Uncategorized','statement'],
    ['t','Sephora',-2200,'Skin Care','statement'],
  ]) await db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
    VALUES(?,'a','2026-10-05',?,?,'CAD',?,'expense','confirmed',?,?,'personal')`).bind(id,merchant,amount,category,source,id).run();
  await db.prepare("INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note) VALUES('choice','personal','t','owner',1,'Skin Care',NULL)").run();
}
