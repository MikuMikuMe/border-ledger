// Made-up receipts. The shops, prices and dates are invented.
type Line={type:string;text:string;amount:string|null;quantity?:number;unit?:string;each?:string;kind?:string;group?:string;clear?:boolean};
type Bought=[printed:string,amount:string|null,quantity?:number,unit?:string];
export type PaperReceipt={id:string;language:'en'|'fr'|'zh'|'ja';paper:string;answer:{merchant:string;date:string;amount:string;currency:string|null;items:Line[]};bought:Bought[]};

const item=(text:string,amount:string|null,more:Partial<Line>={}):Line=>({type:'item',text,amount,kind:'food',group:'other',clear:true,...more});
const line=(type:string,text:string,amount:string|null):Line=>({type,text,amount});

export const receipts:PaperReceipt[]=[
  {id:'en-short-words',language:'en',paper:'NORTH BARN\nKS ORG PNT BTR 9.99\nGV 2% MLK 4L 5.89 D\nSUBTOTAL 15.88\nTOTAL 15.88',
    answer:{merchant:'North Barn',date:'2026-11-02',amount:'15.88',currency:null,items:[item('KS ORG PNT BTR','9.99',{clear:false}),item('GV 2% MLK 4L','5.89',{clear:false}),line('total','SUBTOTAL','15.88')]},
    bought:[['KS ORG PNT BTR','9.99'],['GV 2% MLK 4L','5.89']]},
  {id:'en-weight-and-quantity',language:'en',paper:'GREEN CORNER\nBANANAS\n0.545 kg @ 4.39/kg 2.39\nYOGURT\n2 @ 3.99 7.98\nTOTAL 10.37 CAD',
    answer:{merchant:'Green Corner',date:'2026-11-05',amount:'10.37',currency:'CAD',items:[item('BANANAS',null,{quantity:0.545,unit:'kg',each:'4.39',group:'fruit'}),item('YOGURT',null,{quantity:2,unit:'each',each:'3.99',group:'dairy'})]},
    bought:[['BANANAS','2.39',0.545,'kg'],['YOGURT','7.98',2,'each']]},
  {id:'en-discounts',language:'en',paper:'GREEN CORNER\nCOFFEE BEANS 14.99\nINSTANT SAVINGS -4.00\nEGGS DOZEN 4.29\nSUBTOTAL 15.28\nCOUPON -5.00\nTOTAL 10.28',
    answer:{merchant:'Green Corner',date:'2026-11-06',amount:'10.28',currency:null,items:[item('COFFEE BEANS','14.99',{kind:'drink',group:'coffee_tea'}),line('discount','INSTANT SAVINGS','-4.00'),item('EGGS DOZEN','4.29',{group:'eggs'}),line('total','SUBTOTAL','15.28'),line('discount','COUPON','-5.00')]},
    bought:[['COFFEE BEANS','10.99'],['EGGS DOZEN','4.29']]},
  {id:'en-void-deposit-points',language:'en',paper:'GREEN CORNER\nSPARKLING WATER 3.49\nBOTTLE DEPOSIT 0.10\nBAGELS 3.99\nVOID BAGELS -3.99\nHST 13% 0.45\nPOINTS 35\nTOTAL 4.04',
    answer:{merchant:'Green Corner',date:'2026-11-07',amount:'4.04',currency:null,items:[item('SPARKLING WATER','3.49',{kind:'drink',group:'soft_drinks'}),item('BOTTLE DEPOSIT','0.10'),item('BAGELS','3.99'),line('void','VOID BAGELS','-3.99'),item('HST 13%','0.45'),item('POINTS','35')]},
    bought:[['SPARKLING WATER','3.49']]},
  {id:'en-restaurant',language:'en',paper:'LANTERN HOUSE\n2 x Beef noodle soup 31.00\nIced tea 4.50\nTax 4.62\nTip 6.00\nTotal 46.12',
    answer:{merchant:'Lantern House',date:'2026-11-08',amount:'46.12',currency:null,items:[item('Beef noodle soup','31.00',{quantity:2,group:'prepared'}),item('Iced tea','4.50',{kind:'drink',group:'coffee_tea'}),line('other','Tax','4.62'),line('other','Tip','6.00')]},
    bought:[['Beef noodle soup','31.00',2,'each'],['Iced tea','4.50']]},
  {id:'fr-poids',language:'fr',paper:'ÉPICERIE DU PONT\nPOMMES GALA\n1,250 kg à 3,96 $/kg 4,95\nLAIT 2% 2L 4,79\nRABAIS -0,80\nSOUS-TOTAL 8,94\nTOTAL 8,94',
    answer:{merchant:'Épicerie du Pont',date:'2026-11-10',amount:'8,94',currency:null,items:[item('POMMES GALA','4,95',{quantity:1.25,unit:'kg',each:'3,96',group:'fruit'}),item('LAIT 2% 2L','4,79',{group:'dairy'}),line('discount','RABAIS','-0,80'),line('total','SOUS-TOTAL','8,94')]},
    bought:[['POMMES GALA','4.95',1.25,'kg'],['LAIT 2% 2L','3.99']]},
  {id:'fr-consigne',language:'fr',paper:'DÉPANNEUR ROSE\nEAU PÉTILLANTE 2,49\nCONSIGNE 0,10\nPAPIER HYGIÉNIQUE 8,99\nTPS 0,57\nTVQ 1,14\nTOTAL 13,29',
    answer:{merchant:'Dépanneur Rose',date:'2026-11-11',amount:'13,29',currency:'CAD',items:[item('EAU PÉTILLANTE','2,49',{kind:'drink',group:'soft_drinks'}),item('CONSIGNE','0,10'),item('PAPIER HYGIÉNIQUE','8,99',{kind:'household'}),item('TPS','0,57'),item('TVQ','1,14')]},
    bought:[['EAU PÉTILLANTE','2.49'],['PAPIER HYGIÉNIQUE','8.99']]},
  {id:'fr-restaurant',language:'fr',paper:'CHEZ LÉON\nSoupe à l\'oignon 9,50\nSteak frites 24,00\nPourboire 6,00\nTotal 39,50',
    answer:{merchant:'Chez Léon',date:'2026-11-12',amount:'39,50',currency:null,items:[item("Soupe à l'oignon",'9,50',{group:'prepared'}),item('Steak frites','24,00',{group:'prepared'}),line('other','Pourboire','6,00')]},
    bought:[["Soupe à l'oignon",'9.50'],['Steak frites','24.00']]},
  {id:'zh-hans-supermarket',language:'zh',paper:'晨光超市\n鸡蛋 10枚 ¥12.80\n西红柿 0.62kg x 7.96 ¥4.94\n会员优惠 -1.00\n合计 ¥16.74',
    answer:{merchant:'晨光超市',date:'2026-11-14',amount:'16.74',currency:'CNY',items:[item('鸡蛋 10枚','12.80',{group:'eggs'}),item('西红柿','4.94',{quantity:0.62,unit:'kg',each:'7.96',group:'vegetables'}),line('discount','会员优惠','-1.00'),line('total','合计','16.74')]},
    bought:[['鸡蛋 10枚','12.80'],['西红柿','3.94',0.62,'kg']]},
  {id:'zh-hant-restaurant',language:'zh',paper:'滿香小館\n牛肉麵 x2 360\n珍珠奶茶 65\n服務費 43\n合計 468',
    answer:{merchant:'滿香小館',date:'2026-11-15',amount:'468',currency:'TWD',items:[item('牛肉麵',null,{quantity:2,each:'180',group:'prepared'}),item('珍珠奶茶','65',{kind:'drink',group:'coffee_tea'}),item('服務費','43')]},
    bought:[['牛肉麵','360',2,'each'],['珍珠奶茶','65']]},
  {id:'ja-supermarket',language:'ja',paper:'みどりスーパー\nｷﾞｭｳﾆｭｳ ¥238\n豚こま肉 ¥498\n割引 20% -¥100\n小計 ¥636\n消費税 ¥50\n合計 ¥686',
    answer:{merchant:'みどりスーパー',date:'2026-11-16',amount:'¥686',currency:'JPY',items:[item('ｷﾞｭｳﾆｭｳ','¥238',{group:'dairy'}),item('豚こま肉','¥498',{group:'meat'}),line('discount','割引 20%','-¥100'),line('total','小計','¥636'),item('消費税','¥50')]},
    bought:[['ギュウニュウ','238'],['豚こま肉','398']]},
  {id:'ja-convenience',language:'ja',paper:'あおぞらマート\nおにぎり鮭 @140 x 2 ¥280\nお茶500ml ¥1,150\n取消 お茶500ml -¥1,150\n合計 ¥280\nお預り ¥1,000\nお釣り ¥720',
    answer:{merchant:'あおぞらマート',date:'2026-11-17',amount:'280',currency:'JPY',items:[item('おにぎり鮭','280',{quantity:2,each:'140',group:'prepared'}),item('お茶500ml','¥1,150',{kind:'drink',group:'coffee_tea'}),line('void','取消 お茶500ml','-¥1,150'),item('お預り','¥1,000'),item('お釣り','¥720')]},
    bought:[['おにぎり鮭','280',2,'each']]},
  {id:'ja-izakaya',language:'ja',paper:'居酒屋 月見\n焼き鳥盛り 980\n生ビール x3 1650\nサービス料 263\n合計 2893',
    answer:{merchant:'居酒屋 月見',date:'2026-11-18',amount:'2893',currency:'JPY',items:[item('焼き鳥盛り','980',{group:'prepared'}),item('生ビール','1650',{quantity:3,kind:'drink',group:'alcohol'}),item('サービス料','263')]},
    bought:[['焼き鳥盛り','980'],['生ビール','1650',3,'each']]},
];
