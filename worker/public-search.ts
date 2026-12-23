// The patterns below are a second safety net in the app's six languages. The person still approves the exact words.
const whole=(words:string)=>`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`;
const pattern=(...parts:string[])=>new RegExp(parts.join(''),'iu');
// "2 bedroom", "24 hours" and "17 inch" count something. A recent year beside a price is not an amount either.
const counted='(?! ?(?:bed|bath|people|person|adult|kid|child|inch|cm|mm|km|kg|g|lbs?|oz|ml|l|gb|tb|am|pm|h|hours?|min|minutes?|days?|weeks?|months?|years?|jours?|heures?|mois|semaines?|ans|personnes?|chambres?|horas?|d[ií]as?|semanas?|mes|meses|años?|personas?|habitaci)(?:s|rooms?|ones|ón)?(?![\\p{L}\\p{N}]))';
const amount='(?<![\\p{L}\\p{N}])(?!20[123]\\d(?!\\d))\\d+(?![\\p{L}\\p{N}])'+counted;
const large='(?<![\\p{L}\\p{N}])(?!20[123]\\d(?!\\d))\\d{3,}(?![\\p{L}\\p{N}])';
const regular='rent|salary|wages?|income|mortgage|loan|debt|deposit|loyer|salaire|revenu|hypothèque|alquiler|renta|salario|sueldo|ingresos?|hipoteca';
const price='prices?|priced|costs?|costing|fees?|prix|coûte?|tarif|frais|precio|coste?|costo|cuesta|tarifa';
const paying='pay|paid|paying|earn|earning|spend|spent|spending|worth|budget|balance|savings|payer|payé|dépensé|pagar|pagado|gastar|gastado|presupuesto';
const link='(?: (?:is|was|at|about|around|over|under|below|above|up|to|than|less|more|only|just|a|the|est|à|environ|moins|plus|que|es|unos|cerca|por|menos|más))*';
const quality='(?: (?:a|an|the|too|much|high|low|fair|good|normal|average|usual|typical|reasonable|monthly|for|per|month|un|une|bon|juste|buen|justo))*';
const street='street|st|road|rd|avenue|ave|boulevard|blvd|lane|ln|drive|dr|court|crt|crescent|cres|place|pl|way|square|sq|terrace|highway|hwy|parkway|pkwy|trail|circle';
const via='rue|avenue|boulevard|bd|chemin|allée|impasse|quai|route|calle|avenida|avda|paseo|plaza|camino|carretera';
const zhMoney='房?租金?|价格|價格|价钱|價錢|工资|工資|薪水|[月年]薪|收入|预算|預算|费用?|費用?|花了?|押金|房贷|房貸|家賃|値段|料金|給料|[年月]収|予算';
const personal=[
  // Postal codes of Canada, the United Kingdom and Japan. Those of five digits or more are refused below.
  /\b[A-Z]\d[A-Z][ .-]?\d[A-Z]\d\b/i,
  /\b[A-Z]{1,2}\d[A-Z\d]? ?\d(?![GT]B\b)[ABD-HJLNP-UW-Z]{2}\b/i,
  /\b\d{3}-\d{4}\b/,
  // Streets with a number, before or after the name.
  pattern('(?<![\\p{L}\\p{N}])(?!20[23]\\d(?!\\d))\\d+[a-z]?(?![\\p{L}\\p{N}])',counted,',?(?: (?!(?:in|on|at|near|to|vs|and|for|best|right|easiest|cheapest|fastest|hard|flash|usb|test|tennis|food) )[\\p{L}\\p{N}.\'’-]+){1,3} ',whole(street)),
  pattern(whole('street|road|avenue|boulevard'),' ',amount),
  pattern('\\d ?(?:bis|ter)?,? ?',whole('rue|avenue|boulevard|bd|chemin|allée|impasse|quai|route|place (?:de|du|des)')),
  pattern(whole(via),'(?: [\\p{L}.\'’-]+){0,4},? (?:n[úu]mero )?',amount),
  /[路街道巷弄段] ?\d+(?: ?[号號弄巷](?![线線])|-\d)|\d ?(?:丁目|番地)|\b(?!(?:19|20)\d\d-)\d{1,4}-\d{1,4}-\d{1,4}\b/,
  // Money words before a number, after it, and words that make any number an amount.
  pattern(whole([regular,price,paying].join('|')),link,' ',amount),
  pattern(whole([regular,price,paying].join('|')),' (?:of|for|de|du|para)',link,' (?:',large,counted,'|\\d+$)'),
  pattern(large,quality,' ',whole(regular)),
  pattern('(?:^|',whole('is|at|for|of|about|around|pay|paying'),' )',amount,quality,' ',whole([regular,price].join('|'))),
  pattern(amount,' ',whole('dollar')),
  pattern('\\d ?',whole('dollars|bucks|cents|euros?|eur|pounds|gbp|yuan|rmb|yen|jpy|hkd|pesos?|dólares|francs?')),
  pattern(whole('dollars?|euros?|eur|pounds|gbp|yuan|rmb|yen|jpy|hkd'),' ?\\d'),
  pattern('\\d ',whole('(?:a|per|each|every|par|al|por|cada) (?:month|week|year|mois|semaine|an|mes|semana|año)')),
  pattern('(?:',zhMoney,')[是为為约約大概在のはがをで: ]*(?!20[123]\\d(?!\\d))\\d+(?![\\d ]*(?:室|居|房|人|个|個|年|月|天|日|公斤|寸))'),
  /\d ?[多余]?[万萬千百]?(?:块|塊|元|円|圆|圓|美元|美金|加元|加币|加幣|人民币|人民幣|欧元|歐元|ドル|ユーロ)|(?:每月|每个月|每個月|毎月|月々) ?\d|\d ?(?:[一每]?[个個]月|每月)?的?(?:房租|月租|工资|工資|家賃)/,
];

// Words that may go to a public search. No amounts, addresses, codes or anything long enough to identify somebody.
export function publicSearch(value:unknown){
  if(typeof value!=='string')return null;
  const words=value.normalize('NFKC').trim().replace(/\s+/g,' ');
  if(!/^[\p{L}\p{M}\p{N} ,.'’&?:-]{3,120}$/u.test(words)||/\b(?:CAD|USD|CNY|my|mine)\b/iu.test(words))return null;
  // A year is fine. Any other long number, a grouped or decimal number, or a number beside a currency code may be an amount.
  if(/\d{5,}|\d[.,]\d|\b(?!(?:19|20)\d\d\b)\d{4}\b|\b[A-Z]{3} ?\d|\d ?[A-Z]{3}\b/.test(words))return null;
  return personal.some(pattern=>pattern.test(words))?null:words;
}
