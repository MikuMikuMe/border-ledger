import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

vi.mock('../mobile/node_modules/react-native/index.js',()=>({TurboModuleRegistry:{getEnforcing:()=>({})},StyleSheet:{create:(v:unknown)=>v}}));
const {Analysis,Ledger,Preferences,Session,initialize,setConditions,useStoredDisplay}=await vi.importActual<typeof import('../mobile/qa/services')>('../mobile/qa/services.js');
const {comparisonSeed}=await vi.importActual<{comparisonSeed(day:string):Parameters<typeof initialize>[0]}>('../mobile/qa/home-evidence.mjs');
const payment=JSON.stringify({merchant:'Sephora',amount:'30',currency:'CAD',date:'2026-12-20',accountId:'everyday',category:'Skin Care',kind:'expense',note:null});
const query={startDate:'2026-12-01',endDate:'2026-12-20',includeProvisional:false,reportingCurrency:'CAD',timeZone:'America/Toronto'};

describe('conditions of the Android test ledger',()=>{
  beforeEach(()=>initialize(comparisonSeed('2026-12-20')));
  afterEach(()=>{useStoredDisplay(undefined);vi.useRealTimers();});

  it('holds a slow reply and refuses reads while offline',async()=>{
    vi.useFakeTimers();
    setConditions({network:'slow'});
    const done=vi.fn(),read=Ledger.readReport(query).then(done);
    await vi.advanceTimersByTimeAsync(3900);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    await read;
    setConditions({network:'offline'});
    await expect(Ledger.refreshSnapshot()).rejects.toMatchObject({code:'offline'});
    initialize(comparisonSeed('2026-12-20'));
    await expect(Ledger.refreshSnapshot()).resolves.toBeTruthy();
  });
  it('keeps a payment whose save failed and saves it once when it is resumed',async()=>{
    setConditions({network:'offline'});
    await expect(Ledger.startManualWrite('op','create',payment)).rejects.toMatchObject({code:'offline'});
    expect(await Session.readOperations()).toMatchObject([{operationId:'op',kind:'manual_create',status:'reconciliation_required'}]);
    setConditions({network:'online'});
    const total=async()=>Number((await Ledger.readReport(query)).convertedTotals!.confirmedMinorUnits);
    const before=await total();
    expect(await Ledger.resumeManualWrite('op')).toMatchObject({operationId:'op',status:'completed'});
    expect(await total()).toBe(before+3000);
    expect(await Session.readOperations()).toEqual([]);
    await expect(Ledger.resumeManualWrite('op')).rejects.toThrow();
  });
  it('gives a second owner separate evidence and lets the provider refuse one reviewed question',async()=>{
    initialize(comparisonSeed('2026-12-20'),false,{userId:'second',ledgerId:'second-ledger'});
    expect(JSON.parse(await Ledger.readReportEvidence(query)).report.scope).toMatchObject({ownerId:'second',ledgerId:'second-ledger'});
    const change={kind:'text',ask:{question:'Why?'}};
    const {proof,userId}=JSON.parse(await Analysis.executePulse(JSON.stringify({version:1,operation:'preview',change})));
    expect(userId).toBe('second');
    setConditions({provider:'refuses'});
    await expect(Analysis.executePulse(JSON.stringify({version:1,operation:'confirm',change,proof}))).rejects.toMatchObject({code:'provider_authentication'});
  });
  it('reads and writes the stored display settings, so a restart keeps the default filter',async()=>{
    let stored={appearanceMode:'System',filter:'needs_review',reducedMotion:false};
    useStoredDisplay({getSnapshot:async()=>stored,updateDisplay:async value=>{stored=value;return value;},onChanged:(()=>({remove(){}})) as never});
    expect((await Preferences.getSnapshot()).filter).toBe('needs_review');
    await Preferences.updateDisplay({...stored,filter:'provisional'});
    expect(stored.filter).toBe('provisional');
  });
});
