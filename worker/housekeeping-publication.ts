import type {ReviewDisclosure,ReviewHistory,ReviewPayment} from '../shared/housekeeping';
import type {PulseProof} from '../shared/pulse-operations';
import type {Route} from './ai-http-common';
import {analysisInputError} from './ai-input-error';
import {categoryDigest} from './category-identities';
import {categoryTreeGuard} from './category-store';
import type {D1Statement} from './db-types';
import {financialAuthorityGuard,type financialAuthorityPredicate} from './financial-authority';
import type {Evidence} from './housekeeping-evidence';
import {manualMatchStatements} from './manual-transactions';
import {merchantKey} from './merchant-aliases';
import {hashSecret} from './mobile-auth';
import {publishReview,reviewStateGuard} from './review-publication';

type Journal=ReviewHistory & {retryKey:string;undoKey:string|null;stamp:string;rowHash:string};
type Stored=Omit<Journal,'disclosure'> & {payload:string};
const journal=`SELECT operation_id AS operationId,applied_at AS appliedAt,undone_at AS undoneAt,
  json_extract(after_revision,'$.retryKey') AS retryKey,json_extract(after_revision,'$.rowHash') AS rowHash,
  json_extract(after_revision,'$.stamp') AS stamp,json_extract(undo_json,'$.undoKey') AS undoKey,
  json_remove(undo_json,'$.undoKey') AS payload FROM pulse_review_operations
  WHERE ledger_id=? AND user_id=? AND kind<>'merge' AND json_extract(undo_json,'$.expired') IS NULL`;

function checkpoint({userId,ledgerId,proposal,...review}:ReviewDisclosure) {
  const rows=proposal.rows.map(row=>row.merchant===row.originalMerchant?{...row,originalMerchant:undefined}:row);
  return JSON.stringify({...review,proposal:{...proposal,rows}});
}

function restore(payload:string,{userId,ledgerId}:Route['context']):ReviewDisclosure {
  const review:ReviewDisclosure=JSON.parse(payload);
  for(const row of review.proposal.rows) row.originalMerchant??=row.merchant;
  return {...review,userId,ledgerId};
}

export async function previous({db,context}:Route,id:string):Promise<Journal|null> {
  const row=await db.prepare(journal+' AND operation_id=?').bind(context.ledgerId,context.userId,id).first<Stored>();
  return row?{...row,disclosure:restore(row.payload,context)}:null;
}

export async function readHistory({db,context}:Route,offset=0):Promise<ReviewHistory[]> {
  const rows=await db.prepare(journal+' ORDER BY applied_at DESC,rowid DESC LIMIT 100 OFFSET ?').bind(context.ledgerId,context.userId,offset).all<Stored>();
  return rows.results.map(({operationId,appliedAt,undoneAt,payload})=>({operationId,appliedAt,undoneAt,disclosure:restore(payload,context)}));
}

function futureAliasStatements({db,context}:Route,proposal:Extract<ReviewDisclosure['proposal'],{kind:'alias'}>,undo:boolean,stamp:string) {
  const alias=merchantKey(proposal.alias);
  const permission=financialAuthorityGuard(db,context,'preferences:write');
  const statement=undo
    ?db.prepare('DELETE FROM merchant_aliases WHERE ledger_id=? AND alias_key=? AND canonical=?')
      .bind(context.ledgerId,alias,proposal.canonical)
    :db.prepare(`INSERT INTO merchant_aliases(ledger_id,alias,alias_key,canonical,canonical_key,source,created_at)
      VALUES(?,?,?,?,?,'user',?)`).bind(context.ledgerId,proposal.alias,alias,proposal.canonical,merchantKey(proposal.canonical),stamp);
  return [permission,statement];
}

function aliasStatements(route:Route,review:ReviewDisclosure,undo:boolean,stamp:string) {
  const {proposal}=review;
  if(proposal.kind!=='alias') throw analysisInputError('Invalid request body');
  if(review.choice.decision==='future') return futureAliasStatements(route,proposal,undo,stamp);
  const alias=merchantKey(proposal.alias);
  const {db,context}=route;
  return proposal.rows.filter(row=>merchantKey(row.merchant)===alias).map(row=>
    db.prepare(`INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,merchant) VALUES(?,?,1,?)
      ON CONFLICT(ledger_id,transaction_id) DO UPDATE SET merchant=excluded.merchant,revision=transaction_overrides.revision+1`)
      .bind(context.ledgerId,row.id,undo?null:proposal.canonical));
}

async function authorFor(context:Route['context']) {
  return 'subjectHash' in context?context.subjectHash:hashSecret(context.userId);
}

async function categoryStatements({db,context}:Route,review:ReviewDisclosure,undo:boolean) {
  const {proposal}=review;
  if(proposal.kind!=='category') throw analysisInputError('Invalid request body');
  const row=proposal.rows[0];
  const category=undo?row.category:proposal.category;
  const author=await authorFor(context);
  const revision=row.annotationRevision+(undo?2:1);
  return [
    db.prepare(`INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note)
      SELECT ?,ledger_id,id,?,?,?,note FROM effective_transactions WHERE ledger_id=? AND id=?`)
      .bind(crypto.randomUUID(),author,revision,category,context.ledgerId,row.id),
    db.prepare('UPDATE transactions SET category=?,updated_at=CURRENT_TIMESTAMP WHERE ledger_id=? AND id=?')
      .bind(category,context.ledgerId,row.id),
  ];
}

function changes(route:Route,{review,undoId}:Publication,stamp:string) {
  const undo=Boolean(undoId);
  if(review.choice.decision==='keep_separate') return [];
  const {proposal}=review;
  switch(proposal.kind){
    case 'alias': return aliasStatements(route,review,undo,stamp);
    case 'category': return categoryStatements(route,review,undo);
    case 'duplicate': return manualMatchStatements(route.db,route.context,{
      manualId:proposal.manualId,bankId:proposal.bankId,decision:undo?'dismissed':'confirmed',revision:undo?1:0,
    });
  }
}

function expectedRow(row:ReviewPayment,{proposal,choice}:ReviewDisclosure) {
  if(proposal.kind==='category') return {...row,category:proposal.category,annotationRevision:row.annotationRevision+1};
  if(proposal.kind!=='alias' || choice.decision!=='selected') return row;
  if(merchantKey(row.merchant)!==merchantKey(proposal.alias)) return row;
  return {...row,merchant:proposal.canonical,revision:row.revision+1};
}

function unchangedAlias(prior:Journal,{facts}:Evidence) {
  const {proposal,choice}=prior.disclosure;
  if(proposal.kind!=='alias') return false;
  const alias=facts.aliases.find(row=>row.alias===merchantKey(proposal.alias));
  if(choice.decision!=='future') return !alias;
  return alias?.canonical===proposal.canonical && alias.created===prior.stamp;
}

function unchangedLink(prior:Journal,{facts}:Evidence) {
  const {proposal}=prior.disclosure;
  if(proposal.kind!=='duplicate') return false;
  const match=facts.matches.find(item=>item.manualId===proposal.manualId && item.bankId===proposal.bankId);
  return match?.decision==='confirmed' && match.revision===1;
}

export async function reversible(prior:Journal,evidence:Evidence) {
  const {proposal,choice}=prior.disclosure;
  if(choice.decision==='keep_separate') return true;
  const current=new Map(evidence.facts.payments.map(row=>[row.id,row]));
  const actual=await categoryDigest(proposal.rows.map(row=>current.get(row.id)));
  if(actual!==prior.rowHash) return false;
  switch(proposal.kind){
    case 'alias': return unchangedAlias(prior,evidence);
    case 'category': return evidence.tree.categories.some(item=>item.categoryId===proposal.categoryId && item.name===proposal.category && !item.archived);
    case 'duplicate': return unchangedLink(prior,evidence);
  }
}

type Publication={
  guard:ReturnType<typeof financialAuthorityPredicate>;evidence:Evidence;proof:PulseProof;
  review:ReviewDisclosure;retryKey:string;undoId?:string;signal:AbortSignal;
};

function assertCheckpointSize(checkpointJson:string) {
  if(new TextEncoder().encode(checkpointJson).byteLength>65400) throw analysisInputError('Invalid request body');
}

async function journalStatements({db,context}:Route,{review,proof,retryKey,undoId}:Publication,stamp:string):Promise<D1Statement[]> {
  const {ledgerId,userId}=context;
  const checkpointJson=checkpoint(review);
  assertCheckpointSize(checkpointJson);
  if(undoId) return [
    reviewStateGuard(db,context,`EXISTS(SELECT 1 FROM pulse_review_operations
      WHERE ledger_id=? AND user_id=? AND operation_id=? AND undone_at IS NULL AND undo_json=?)`,
      [ledgerId,userId,undoId,checkpointJson]),
    db.prepare(`UPDATE pulse_review_operations SET undone_at=unixepoch(),undo_json=json_set(undo_json,'$.undoKey',?)
      WHERE ledger_id=? AND user_id=? AND operation_id=?`).bind(retryKey,ledgerId,userId,undoId),
  ];
  const rowHash=await categoryDigest(review.proposal.rows.map(row=>expectedRow(row,review)));
  const after=JSON.stringify({rowHash,retryKey,stamp});
  const kind=review.choice.decision==='keep_separate'?'keep_separate':review.proposal.kind;
  return [db.prepare(`INSERT INTO pulse_review_operations
    (ledger_id,user_id,operation_id,kind,preview_hash,before_revision,after_revision,undo_json) VALUES(?,?,?,?,?,?,?,?)`)
    .bind(ledgerId,userId,proof.nonce,kind,proof.previewHash,review.revision,after,checkpointJson)];
}

export async function publishHousekeeping(route:Route,publication:Publication) {
  const {guard,evidence,proof}=publication;
  const {db,context}=route;
  const stamp=new Date().toISOString();
  const writes=await changes(route,publication,stamp);
  const journal=await journalStatements(route,publication,stamp);
  publication.signal.throwIfAborted();
  await publishReview(db,context,[
    reviewStateGuard(db,context,`unixepoch()<? AND ${guard.sql}`,[proof.expiresAt,...guard.bindings]),
    categoryTreeGuard(db,context,evidence.tree.treeVersion),evidence.guard,
    ...writes,...journal,
  ]);
}
