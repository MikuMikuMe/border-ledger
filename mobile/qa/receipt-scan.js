let scans=0;
const text='COFFEE SHOP\n2026-11-20\nTOTAL CAD 12.50';
export function resetReceiptScan(){scans=0;}
export default {
  async scan(){
    scans++;
    if(scans===3)throw Object.assign(new Error('Offline'),{code:'scanner_offline'});
    if(scans===4)return null;
    return text;
  },
  async scanForCloud(){throw Error('Image capture disabled in the synthetic host');},
};

export async function receiptProbe(action,body,fallback){
  if(action==='ocr_settings')return 'null';
  if(action!=='receipt')return fallback(action,body);
  const input=JSON.parse(body);
  const approved=input.confirmed===true && input.provider==='openai' && input.configurationRevision==='synthetic-revision';
  if(!approved||input.text!==text)throw Error('Unreviewed capture');
  const suggestion={merchant:'COFFEE SHOP',date:'2026-11-20',amount:null,currency:'CAD'};
  return JSON.stringify({suggestion,amountConflict:true});
}
