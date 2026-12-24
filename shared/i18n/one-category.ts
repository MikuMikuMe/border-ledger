import {localeTags,type Locale} from './locales';
import {local} from './housekeeping';
import type {OneCategoryPrompt} from '../one-category';

const words={
  title:['Same payment, two categories','同一付款，两个类别','同一付款，兩個類別','同じ支払いに2つの分類','Même paiement, deux catégories','Mismo pago, dos categorías'],
  question:['@ was in “#” before and is in “¤” now. Use one category?','@之前归为“#”，现在归为“¤”。要统一类别吗？','@之前歸為「#」，現在歸為「¤」。要統一類別嗎？','@は以前「#」、今は「¤」です。分類をそろえますか？','@ était dans « # » et se trouve dans « ¤ ». Utiliser une seule catégorie ?','@ estaba en «#» y ahora está en «¤». ¿Usar una sola categoría?'],
  all:['Applies to all # payments of this amount.','将应用于全部#笔相同金额的付款。','將套用至全部#筆相同金額的付款。','同じ金額の支払い#件すべてに適用します。','S’applique aux # paiements de ce montant.','Se aplica a los # pagos de este importe.'],
  use:['Use “#”','统一为“#”','統一為「#」','「#」にそろえる','Utiliser « # »','Usar «#»'],
  keep:['Keep both','保留两个','保留兩個','このまま残す','Garder les deux','Mantener ambas'],
  saved:['@ is now in “#”.','@已归为“#”。','@已歸為「#」。','@を「#」にそろえました。','@ est maintenant dans « # ».','@ ahora está en «#».'],
  undo:['Undo','撤销','復原','元に戻す','Annuler','Deshacer'],
} as const satisfies Record<string,readonly [string,string,string,string,string,string]>;

type Names={shop?:string;from?:string;to?:string};
function writer(locale:Locale){
  const index=localeTags.indexOf(locale);
  // One pass, because a shop or category name can hold any of these marks itself.
  return (key:keyof typeof words,{shop='',from='',to=''}:Names={})=>
    words[key][index].replace(/[@#¤]/g,mark=>({'@':shop,'#':from,'¤':to})[mark]!);
}
type Write=ReturnType<typeof writer>;
type Refresh=()=>Promise<unknown>;

function questionView(prompt:OneCategoryPrompt,write:Write,refresh:Refresh){
  if(!prompt.question)return null;
  const {moved:{merchant,from,to},offers}=prompt.question;
  const payments=new Set(offers.flatMap(offer=>offer.rows.map(row=>row.id))).size;
  return {
    text:write('question',{shop:merchant,from,to}),
    // With one choice left, the payments that stay are not known here.
    all:offers.length>1?write('all',{from:String(payments)}):'',
    options:[...offers.map(offer=>({label:write('use',{from:offer.category}),run:()=>prompt.use(offer,refresh)})),
      {label:write('keep'),run:()=>prompt.keepBoth(refresh)}],
  };
}

export function oneCategoryView(prompt:OneCategoryPrompt,locale:Locale,refresh:Refresh){
  const write=writer(locale),{saved,failure,busy}=prompt;
  const question=questionView(prompt,write,refresh);
  if(!saved&&!question)return null;
  return {
    title:write('title'),busy,question,failure:failure?local(locale,failure):'',
    saved:saved?write('saved',{shop:saved.offer.rows[0].merchant,from:saved.offer.category}):'',
    undo:{label:write('undo'),run:()=>prompt.undo(refresh)},
  };
}
