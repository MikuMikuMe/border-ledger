import {iconLabels} from './icon-copy';
export type IconChoice = {
  fallbackKey:string; choice:'manual'|'custom'|'suggested'; revision:number; assetId:string|null;
};
export type IconCategory = {name:string; categoryId?:string; parent?:string|null; icon?:IconChoice};

// Original paths on the Pulse 24-unit grid, shared by SVG and Skia.
function glyph(key:string,label:string,aliases:string,path:string){
  return {key,label,aliases,path};
}
const families = {
  Everyday:[
    glyph('basket','Basket','groceries|grocery|food|metro groceries|超市|买菜|食品|食料品|courses|comestibles','M2 9H22L19 20H5ZM7 9L10 4M17 9L14 4M9 13V16M15 13V16'),
    glyph('cup','Cup','coffee|cafe|tea|咖啡|茶|コーヒー|café','M4 9H17V16Q17 21 12 21H9Q4 21 4 16ZM17 10H19A3 3 0 0 1 19 16H17M7 3V5M11 3V5M15 3V5'),
    glyph('fork','Utensils','restaurant|restaurants|dining|meal|meals|breakfast|lunch|dinner|eating out|餐饮|餐飲|外食|restaurante','M3 3V9Q6 13 9 9V3M6 3V21M18 21V3Q13 6 13 13H18'),
    glyph('takeout','Takeout box','delivery|takeaway|外卖|外賣|出前|livraison|entrega','M4 9H20L18 21H6ZM4 9L2 5H10L12 9L14 5H22L20 9M8 14Q12 18 16 14'),
    glyph('bag','Bag','shopping|clothing|clothes|购物|購物|服装|買い物|achats|compras','M5 8H19L21 21H3ZM9 10V6A3 3 0 0 1 15 6V10'),
  ],
  'Personal care':[
    glyph('pump','Pump bottle','skin care|skincare|lotion|personal care|护肤|護膚|护肤品|護膚品|スキンケア|soins de la peau|cuidado de la piel','M8 3H17L20 5M12 3V7M9 10V7H15V10M8 10H16Q18 10 18 12V19Q18 21 16 21H8Q6 21 6 19V12Q6 10 8 10ZM10 15H14'),
    glyph('drop','Droplet','water|hydration|水|保湿|保濕','M12 2Q5 11 5 15A7 7 0 0 0 19 15Q19 11 12 2Z'),
    glyph('compact','Compact','beauty|makeup|cosmetics|化妆品|化妝品|美容|maquillage|maquillaje','M5 13A8 8 0 1 1 19 13M3 15Q12 10 21 15V17Q12 24 3 17ZM11 18H13'),
    glyph('scissors','Scissors','haircut|haircuts|salon|理发|理髮|美发|coiffure','M9 16A3 3 0 1 1 3 16A3 3 0 1 1 9 16L20 3M15 16A3 3 0 1 0 21 16A3 3 0 1 0 15 16L4 3'),
    glyph('comb','Comb','hair|hair care|美髮|护发','M3 16V7H21V16M6 11V16M9 11V16M12 11V16M15 11V16M18 11V16'),
    glyph('sun','Sun','sunscreen|sun care|spf|tanning|防晒|防曬|日晒|日焼け|soin solaire|protector solar','M12 17A5 5 0 1 0 12 7A5 5 0 0 0 12 17ZM12 2V4M12 20V22M2 12H4M20 12H22M4.9 4.9L6.3 6.3M17.7 17.7L19.1 19.1M4.9 19.1L6.3 17.7M17.7 6.3L19.1 4.9'),
    glyph('leaf','Leaf','botanical|herbal|natural|plant|叶子|葉子|植物|リーフ|feuille|hoja','M19 5C12 5 5 8 5 15C5 18 6 19 5 19C12 19 19 12 19 5ZM5 19C7 14 11 10 16 8'),
  ],
  Travel:[
    glyph('tram','Tram','transit|transport|transportation|metro transit|公交|交通|地铁|地鐵|transporte','M5 8Q5 5 8 5H16Q19 5 19 8V17H5ZM5 12H19M12 5V12M7 17L4 21M17 17L20 21M10 2H14'),
    glyph('train','Train','rail|railway|火车|火車|電車|tren','M5 17V9Q5 3 12 3Q19 3 19 9V17L16 19H8ZM5 11H19M9 15H9.1M15 15H15.1M8 19L6 22M16 19L18 22'),
    glyph('car','Car','auto|taxi|ride|car rental|rental car|租车|租車|レンタカー|location de voiture|alquiler de coche|汽车|汽車|打车|voiture|coche','M3 18V12L6 5H18L21 12V18ZM3 11H21M6 15H7M17 15H18M6 18V21M18 18V21'),
    glyph('fuel','Fuel pump','gas|gasoline|petrol|加油|汽油|essence|gasolina','M3 21H15M5 21V3H14V21M5 10H14M14 13Q17 11 17 16A2 2 0 0 0 21 16V8L18 5'),
    glyph('plane','Plane','flight|flights|airfare|机票|機票|航空|vol|vuelo','M10 9L10 5Q12 0 14 5V9L21 14V16L14 14V18L16 21L12 20L8 21L10 18V14L3 16V14Z'),
    glyph('suitcase','Suitcase','travel|vacation|hotel|旅行|旅游|旅遊|voyage|viaje','M4 7H20V20H4ZM9 7V3H15V7M8 11V16M16 11V16'),
  ],
  Home:[
    glyph('house','House','home|housing|mortgage|rent|apartment rent|house rent|monthly rent|房租|租金|租房|家賃|loyer|alquiler|vivienda|住房|房屋|住宅|logement|casa','M3 11L12 3L21 11V21H15V15H9V21H3Z'),
    glyph('key','Key','rental|keys','M12 13A6 6 0 1 1 15 10L10 15H7V18H4V21H2V17ZM16 7H16.2'),
    glyph('sofa','Sofa','furniture|家居|家具|meubles|muebles','M5 11V6H19V11M6 14H18V12A2 2 0 1 1 22 12V18H2V12A2 2 0 1 1 6 12ZM5 18V21M19 18V21'),
    glyph('bulb','Light bulb','utilities|power|electricity|电费|電費|水电|électricité|electricidad','M9 17Q9 15 7 13A7 7 0 1 1 17 13Q15 15 15 17ZM10 21H14'),
    glyph('wifi','Wi-Fi','internet|broadband|网络|網路|网费','M2 9Q12 0 22 9M5 13Q12 6 19 13M8 16Q12 12 16 16M12 20H12.1'),
    glyph('wrench','Wrench','repairs|maintenance|维修|維修|修理','M10 10A6 6 0 0 1 17 3L13 7L17 11L21 7A6 6 0 0 1 14 14L7 21A3 3 0 0 1 3 17Z'),
  ],
  'Health and family':[
    glyph('cross','Cross','health|medical|doctor|医疗|醫療|健康|santé|salud','M9 3H15V9H21V15H15V21H9V15H3V9H9Z'),
    glyph('pill','Pill','pharmacy|medicine|药品|藥品|薬局|pharmacie|farmacia','M4 13L13 4A5 5 0 0 1 20 11L11 20A5 5 0 0 1 4 13ZM8 9L15 16'),
    glyph('heart','Heart','family|love|家庭|家族|famille|familia','M12 21L4 13C-2 6 7 0 12 7C17 0 26 6 20 13Z'),
    glyph('dumbbell','Dumbbell','gym|fitness|sports|健身|运动|運動|ジム','M7 12H17M4 6H7V18H4ZM17 6H20V18H17ZM2 10V14M22 10V14'),
    glyph('paw','Paw','pet|pets|vet|宠物|寵物|ペット|mascotas','M6 17Q12 5 18 17Q20 23 12 20Q4 23 6 17ZM4 9V10M9 5V7M15 5V7M20 9V10'),
    glyph('stroller','Stroller','childcare|kids|baby|育儿|育兒|托儿|保育','M2 5H5L7 11H21Q20 17 14 17H11Q7 17 7 11M13 11V3Q20 3 21 11M9 21H9.2M18 21H18.2'),
  ],
  Leisure:[
    glyph('film','Film','entertainment|cinema|movies|娱乐|娛樂|电影|電影|映画|ciné|cine','M3 4H21V20H3ZM7 4V20M17 4V20M3 9H7M3 15H7M17 9H21M17 15H21'),
    glyph('ticket','Ticket','concert|events|门票|門票|演唱会','M3 6H21V10Q17 12 21 14V18H3V14Q7 12 3 10ZM14 6V9M14 12V12.1M14 15V18'),
    glyph('music','Music','audio|音乐|音樂|音楽|musique|música','M9 17A3 3 0 1 1 3 17A3 3 0 1 1 9 17V6L20 3V14A3 3 0 1 1 14 14A3 3 0 1 1 20 14'),
    glyph('camera','Camera','photography|photo|photos|相机|相機|写真|カメラ|appareil photo|cámara','M4 8H20V19H4ZM9 8L11 5H13L15 8M12 17A3.5 3.5 0 1 0 12 10A3.5 3.5 0 0 0 12 17ZM17 11H17.1'),
    glyph('book','Book','books|reading|hobbies|书籍|書籍|图书|本|livres|libros','M12 7Q8 4 2 5V19Q8 18 12 21Q16 18 22 19V5Q16 4 12 7V21'),
    glyph('controller','Controller','games|gaming|游戏|遊戲|ゲーム|jeux|juegos','M5 7Q12 5 19 7Q26 24 17 17L15 15H9L7 17Q-2 24 5 7ZM6 11H10M8 9V13M16 10H16.1M18 12H18.1'),
    glyph('gift','Gift','gifts|礼物|禮物|プレゼント|cadeaux|regalos','M3 8H21V12H3ZM5 12V21H19V12M12 21V8Q5 8 6 4Q9 0 12 8Q15 0 18 4Q19 8 12 8'),
  ],
  'Work and services':[
    glyph('briefcase','Briefcase','work|business|工作|办公|仕事|travail|trabajo','M3 7H21V20H3ZM9 7V4H15V7M3 11Q12 15 21 11M12 13V15'),
    glyph('laptop','Laptop','computer|software|technology|电子产品|電子產品|软件|軟體|パソコン|logiciel','M5 16V5H19V16M2 16H22L20 19H4Z'),
    glyph('cap','Graduation cap','study|school|education|tuition|学习|教育|学费|學費|école|estudios','M2 9L12 4L22 9L12 14ZM6 11V17Q12 21 18 17V11M22 9V16'),
    glyph('phone','Phone','mobile|cell|手机|手機|话费|携帯|teléfono','M6 3H18V21H6ZM11 17H13'),
    glyph('calendar','Calendar','schedule|services|日历|日曆|服务','M3 6H21V21H3ZM8 3V8M16 3V8M3 11H21M8 15H11'),
    glyph('repeat','Repeat','subscription|subscriptions|recurring|订阅|訂閱|定期|abonnements|suscripciones','M4 11V6H20L16 2M20 6L16 10M20 13V18H4L8 22M4 18L8 14'),
  ],
  Money:[
    glyph('wallet','Wallet','income|salary|pay|收入|工资|工資|給料|revenu|ingresos','M4 7L17 3V7M3 7H20V20H3ZM20 11H15A2 2 0 0 0 15 16H20'),
    glyph('bank','Bank','banking|savings|银行|銀行|储蓄|banque|banco','M2 9L12 3L22 9ZM6 12V17M12 12V17M18 12V17M3 21H21'),
    glyph('coins','Coins','fees|bank fees|cash|手续费|手續費|现金|手数料|frais','M3 8C3 4 15 4 15 8C15 12 3 12 3 8V17Q8 21 13 18M3 13Q8 17 13 14M15 8V11M13 16A4 4 0 1 1 21 16A4 4 0 1 1 13 16'),
    glyph('arrows','Arrows','transfer|transfers|转账|轉帳|振込|virement|transferencias','M3 8H21L16 3M21 16H3L8 21'),
    glyph('shield','Shield','insurance|保险|保險|保険|assurance|seguro','M4 6L12 3L20 6Q21 17 12 21Q3 17 4 6ZM9 12L11 14L15 10'),
    glyph('receipt','Receipt','bill|bills|账单|帳單|收据|收據|領収書|factures|facturas','M5 3H19V21L15 18L12 21L9 18L5 21ZM9 8H15M9 12H13'),
  ],
};

function normalize(text:string){
  return text.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{P}\p{Z}\s]/gu,'');
}

export const symbols=Object.entries(families).flatMap(([family,items])=>items.map(item=>({
  ...item,family,terms:[...iconLabels(item.label),item.key,...item.aliases.split('|')].map(normalize),
  familyTerms:iconLabels(family).map(normalize),
})));
const byKey=new Map(symbols.map(item=>[item.key,item]));
const byTerm=new Map(symbols.flatMap(item=>item.terms.map(term=>[term,item] as const)));
export const getSymbol=(key:string)=>byKey.get(key);

export function suggestions(name:string){
  const term=normalize(name);
  if(['apple','苹果','蘋果'].includes(term))return ['basket','laptop','phone'].map(key=>byKey.get(key)!);
  const match=byTerm.get(term);
  if(match?.key==='pump')return ['pump','drop','sun','leaf','heart'].map(key=>byKey.get(key)!);
  return match?[match,...symbols.filter(s=>s.family===match.family&&s!==match).slice(0,4)]:[];
}

export function searchIcons(search:string){
  const query=normalize(search);
  const exact=byTerm.get(query);
  const matches=symbols.filter(item=>item.terms.some(term=>term.includes(query))||item.familyTerms.some(term=>term.includes(query)));
  return exact?[exact,...matches.filter(item=>item!==exact)]:matches;
}

export function resolveIcon(category:IconCategory,parent?:IconCategory){
  const inherited=parent?categorySymbol(parent):byTerm.get(normalize(category.parent??''));
  const symbol=categorySymbol(category)||inherited;
  return {key:symbol?.key??'initial',initial:category.name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase()??'•',symbol};
}

function categorySymbol({categoryId,icon,name}:IconCategory){
  const local=byTerm.get(normalize(name));
  if(!categoryId||!icon)return local;
  // Older automatic rent suggestions cached the key glyph.
  const suggestedKey=icon.choice==='suggested'&&icon.fallbackKey==='key';
  if(suggestedKey&&local?.key==='house')return local;
  return getSymbol(icon.fallbackKey)??local;
}
