import {askRequests} from '../pulse-operations';
import {localeTags,type Locale} from './locales';

const rows={
  who:['{provider} answers questions like this one. It receives your question and what it needs from your ledger: amounts, dates, shops, payments, budget, bills, income and cash.','这类问题由 {provider} 回答。它会收到你的问题，以及回答所需的账本内容：金额、日期、商户、付款、预算、账单、收入和现金。','這類問題由 {provider} 回答。它會收到你的問題，以及回答所需的帳本內容：金額、日期、商戶、付款、預算、帳單、收入和現金。','このような質問には {provider} が答えます。質問と、回答に必要な家計簿の内容（金額、日付、店、支払い、予算、請求、収入、現金）を受け取ります。','{provider} répond aux questions comme celle-ci. Il reçoit votre question et ce qu’il lui faut dans votre registre : montants, dates, commerces, paiements, budget, factures, revenus et liquidités.','{provider} responde a preguntas como esta. Recibe tu pregunta y lo que necesita de tu registro: importes, fechas, comercios, pagos, presupuesto, facturas, ingresos y efectivo.'],
  cost:['One question can take up to {n} requests, a web search up to {m}, and {provider} may charge for them. You can switch this off in Settings.','一个问题最多需要 {n} 次请求，网上搜索最多 {m} 次，{provider} 可能会收费。你可以在“设置”中关闭。','一個問題最多需要 {n} 次請求，網路搜尋最多 {m} 次，{provider} 可能會收費。你可以在「設定」中關閉。','1つの質問につき最大 {n} 回、ウェブ検索では最大 {m} 回のリクエストがあり、{provider} から料金が請求される場合があります。設定でオフにできます。','Une question peut demander jusqu’à {n} requêtes, une recherche web jusqu’à {m}, que {provider} peut facturer. Vous pouvez désactiver cela dans Réglages.','Una pregunta puede necesitar hasta {n} solicitudes, una búsqueda web hasta {m}, y {provider} puede cobrarlas. Puedes desactivarlo en Ajustes.'],
  title:['Let AI answer?','让 AI 回答吗？','讓 AI 回答嗎？','AI に答えてもらいますか？','Laisser l’IA répondre ?','¿Dejar que responda la IA?'],
} satisfies Record<string,[string,string,string,string,string,string]>;

/** Said once: who answers, what it receives, how many requests that can take, and where to switch it off. */
export function consentCopy(locale:Locale,provider:string){
  const index=localeTags.indexOf(locale);
  const lines=[rows.who[index],rows.cost[index].replace('{n}',String(askRequests)).replace('{m}',String(askRequests+1))];
  return {title:rows.title[index],lines:lines.map(line=>line.replace('{provider}',provider))};
}
