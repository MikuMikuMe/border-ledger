import {describe,expect,it} from 'vitest';
import auth from '../shared/i18n/mobile/auth';
import budget from '../shared/i18n/mobile/budget';
import details from '../shared/i18n/mobile/details';
import finance from '../shared/i18n/mobile/finance';
import merchants from '../shared/i18n/mobile/merchants';
import shell from '../shared/i18n/mobile/shell';
import tools from '../shared/i18n/mobile/tools';
import update from '../shared/i18n/mobile/update';
import wealth from '../shared/i18n/mobile/wealth';

const rows=Object.entries({...auth,...budget,...details,...finance,...merchants,...shell,...tools,...update,...wealth}) as [string,string[]][];
// The word each language uses for an action. A Japanese Retry once said "please cancel" and saved the payment.
const verbs:Record<string,RegExp[]>={
  Retry:[/重试|重新/,/重試|重新/,/再試行|再読み込み/,/Réessayer/,/Reintentar|Volver a/],
  Discard:[/放弃/,/捨棄/,/破棄/,/Abandonner/,/Descartar/],
  Cancel:[/取消/,/取消/,/キャンセル/,/Annuler/,/Cancelar/],
  Undo:[/撤销|取消/,/撤銷|復原|取消/,/元に戻す|解除/,/Annuler|Dissocier/,/Deshacer|Desagrupar/],
  Revoke:[/撤销/,/撤銷/,/取り消/,/Révoquer/,/Revo/],
  Delete:[/删除/,/刪除/,/削除/,/Supprimer/,/Eliminar/],
  Remove:[/删除|移除/,/刪除|移除/,/削除/,/Supprimer|Retirer/,/Eliminar|Quitar/],
  Disconnect:[/断开/,/斷開|中斷/,/解除/,/Déconnecter/,/Desconectar/],
  Restore:[/恢复/,/恢復|還原/,/復元/,/Rétablir|Restaurer/,/Restaurar/],
};

describe('Android labels',()=>{
  it.each(Object.keys(verbs))('name the action "%s" in every language',verb=>{
    const labels=rows.filter(([key])=>key===verb||key.startsWith(verb+' ')&&key.length<46);
    expect(labels.length).toBeGreaterThan(0);
    const wrong=labels.flatMap(([key,[,...texts]])=>texts.filter((text,i)=>!verbs[verb][i].test(text)).map(text=>key+' → '+text));
    expect(wrong).toEqual([]);
  });

  it('keep every placeholder and leave no English section name behind',()=>{
    const slots=(text:string)=>[...text.matchAll(/\{\w+\}/g)].map(([slot])=>slot).sort();
    const wrong=rows.flatMap(([key,[,...texts]])=>texts.filter(text=>`${slots(text)}`!==`${slots(key)}`||/\bWealth\b/.test(text)).map(text=>key+' → '+text));
    expect(wrong).toEqual([]);
  });
});
