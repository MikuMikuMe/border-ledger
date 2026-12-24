// Plain questions about total spending that the device answers by itself, with or without a day, week or month in them.
// A question must be only that. One more word, such as a shop, "without", "can" or a second period, and it is not one of these.
export const whens=['today','yesterday','week','lastWeek','month','lastMonth'] as const;
export type When=typeof whens[number];
type Language={joined?:true;periods:Record<When,string>;totals:RegExp[]};

const english:Language={
  periods:{today:'today(?: ?s)?',yesterday:'yesterday(?: ?s)?',week:'this week(?: ?s)?',lastWeek:'last week(?: ?s)?',month:'this month(?: ?s)?',lastMonth:'last month(?: ?s)?'},
  totals:[
    /^(?:(?:please )?(?:tell|show) me )?(?:how much(?: money)?|what) (?:did|have|had) (?:i|we) (?:spend|spent)(?: in total| total| altogether| overall)?(?: so far)?(?: for| in| during)?$/,
    /^(?:(?:please )?(?:tell|show) me )?how much(?: money)? (?:i|we)(?: ?ve| have)? spent(?: in total| total| altogether| overall)?(?: so far)?(?: for| in| during)?$/,
    /^how much (?:did (?:i|we) pay|have (?:i|we) paid)$/,
    /^(?:(?:please )?(?:tell|show|give) me |(?:what ?s|what (?:is|was|are|were)|how much (?:is|was|are|were)) )?(?:my |our |the )?(?:total |overall )?(?:spendings?|spend|expenses?|expenditures?|total)(?: total)?(?: so far)?(?: for| in| of| from| during)?$/,
  ],
};
// Simplified and traditional together, because people mix them.
const chinese:Language={
  joined:true,
  periods:{today:'今天|今日',yesterday:'昨天|昨日',week:'[这這本][周週]|[这這][个個]?(?:星期|[礼禮]拜)',lastWeek:'上[周週]|上[个個]?(?:星期|[礼禮]拜)',month:'[这這][个個]?月|本月',lastMonth:'上[个個]?月'},
  totals:[
    /^(?:[请請][问問]|告[诉訴]我)?(?:我[们們]?)?的?(?:一共|[总總]共|共|[总總][计計])?(?:[花用]了?|消[费費]了?|花[费費]了?|支出了?)多少[钱錢]?了?[啊呢呀]?$/,
    /^(?:我[们們]?)?的?[总總]?(?:支出|花[费費]|消[费費]|[开開][销銷]|花[销銷])(?:[总總][额額]|合[计計])?(?:一共|[总總]共)?[是有]?(?:多少)?[钱錢]?[啊呢呀]?$/,
    /^(?:[总總][额額]|[总總]共多少)$/,
  ],
};
const japanese:Language={
  joined:true,
  periods:{today:'今日|本日|きょう',yesterday:'昨日|きのう',week:'今週',lastWeek:'先週',month:'今月',lastMonth:'先月'},
  totals:[
    /^(?:私は|私の|は|の|に)*(?:全部で|合計で?|トータルで)?(?:お金を?)?(?:いくら|何円|どれくらい|どのくらい)(?:お金を)?使(?:った|いました|ってる|ってます|っている|っています)(?:か|の|っけ|のか|んですか|のですか)?$/,
    /^(?:私は|私の|は|の|に)*総?(?:支出|出費|合計|使った(?:お金|金額|額))(?:の?合計|総額|額)?(?:は|って)?(?:いくら|何円)?(?:です|でした|だった)?か?$/,
  ],
};
const french:Language={
  periods:{today:'aujourd ?hui',yesterday:'hier',week:'cette semaine',lastWeek:'(?:la )?semaine (?:derniere|passee)',month:'ce mois(?: ci)?',lastMonth:'(?:le )?mois (?:dernier|passe)'},
  totals:[
    /^(?:dis moi |montre moi )?combien (?:d argent )?(?:ai je|avons nous|a t on|(?:est ce que )?(?:j ?ai|nous avons|on a)) depense(?: d argent)?(?: au total| en tout)?(?: pour| en| pendant)?$/,
    /^(?:j ?ai|nous avons|on a) depense combien(?: d argent)?$/,
    /^qu ?(?:ai je|est ce que j ?ai) depense$/,
    /^(?:quel(?:le)?s? (?:est|sont|etaient|etait|ont ete|a ete) |c est quoi |montre moi )?(?:mes |mon |nos |les |le |la )?(?:depenses?(?: totales?)?|total(?: (?:des|de mes|de nos) depenses)?)(?: du| de la| de| d| pour| en)?$/,
  ],
};
const spanish:Language={
  periods:{today:'hoy',yesterday:'ayer',week:'esta semana',lastWeek:'(?:la )?(?:semana pasada|pasada semana)',month:'este mes',lastMonth:'(?:el )?(?:mes pasado|pasado mes)'},
  totals:[
    /^(?:dime |muestrame )?(?:cuanto(?: dinero)?|que) (?:he gastado|hemos gastado|gaste|gastamos|llevo gastado|llevamos gastado)(?: yo)?(?: en total)?(?: en| durante)?$/,
    /^(?:cual(?:es)? (?:es|son|fue|fueron|ha sido|han sido) |cuanto (?:es|fue) |dime |muestrame )?(?:mis? |nuestros? |el |los )?(?:gastos?(?: total(?:es)?)?|total(?: gastado| de (?:mis |los )?gastos)?)(?: del?| en| para)?$/,
  ],
};
const languages=[english,chinese,japanese,french,spanish];

// Small letters without accents or signs, so "what's" and "whats", or "dépensé" and "depense", are one spelling.
function plain(question:string){
  const letters=question.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC');
  return letters.replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function without(text:string,period:string,joined?:true){
  const found=(joined?new RegExp(period,'u'):new RegExp(`(?<!\\S)(?:${period})(?!\\S)`,'u')).exec(text);
  if(!found)return null;
  const rest=[text.slice(0,found.index),text.slice(found.index+found[0].length)];
  return rest.join(joined?'':' ').replace(/ +/g,' ').trim();
}
function readIn({joined,periods,totals}:Language,question:string){
  const text=joined?question.replaceAll(' ',''):question;
  const isTotal=(rest:string|null)=>rest!==null&&totals.some(pattern=>pattern.test(rest));
  if(isTotal(text))return {when:null};
  const when=whens.find(item=>isTotal(without(text,periods[item],joined)));
  return when?{when}:null;
}
/** What a question about total spending asks for: a day, week or month, or null for the period of the page. Undefined when it asks for anything else. */
export function askedTotal(question:string):{when:When|null}|undefined{
  const text=plain(question);
  for(const language of languages){
    const found=readIn(language,text);
    if(found)return found;
  }
}
