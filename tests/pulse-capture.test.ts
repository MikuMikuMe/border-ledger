import {createRequire} from 'node:module';
import {describe,expect,it,onTestFinished,vi} from 'vitest';
import {ToolsController, canAuthorize} from '../mobile/src/features/tools/ToolsController';
import {capture,fixture} from '../mobile/src/dev/toolsFixtures';
import {usePulseFixture} from './helpers/pulse-preferences';
import {callRoute,routeRequest} from './helpers/tenant-routes';
import {event} from './helpers/alerts';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  useWindowDimensions:()=>({width:360,fontScale:2}),Text:'Text',View:'View',Pressable:'Pressable',
  ActivityIndicator:'ActivityIndicator',ScrollView:'ScrollView',StyleSheet:{create:(v:unknown)=>v},
}));
const views='../mobile/src/features/tools/ToolsViews';
const {CaptureView}=await import(views);
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;

async function launch(){
  const {ports,writes}=fixture();
  const ledger=vi.spyOn(ports.ledger,'getSnapshot');
  const preferences=vi.spyOn(ports.preferences,'readReporting');
  const files=vi.spyOn(ports.files,'getSnapshot');
  const controller=new ToolsController(ports,undefined,true);
  await controller.start();
  const element=()=>React.createElement(CaptureView,{dark:true,controller,operationId:()=>'capture-test'});
  let tree:any;
  await act(async()=>{tree=create(element());});
  onTestFinished(async()=>{controller.dispose();await act(async()=>tree.unmount());});
  const button=(label:string)=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel===label)[0];
  const text=()=>tree.root.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join('\n');
  const press=(label:string)=>act(async()=>button(label).props.onPress());
  const resume=()=>act(async()=>{await controller.resume();tree.update(element());});
  return {button,text,press,resume,controller,ports,writes,ledger,preferences,files};
}

describe('capture happy',()=>{
  it('opens and resumes without reading the ledger files or reporting settings',async()=>{
    const {ledger,preferences,files,resume}=await launch();
    await resume();
    expect([ledger,files,preferences].map(fn=>fn.mock.calls.length)).toEqual([0,0,0]);
  });
  it('shows listener and pending count before independent delivery settings',async()=>{
    const {text,press,button,writes}=await launch();
    expect(text()).toContain('Listener connected');
    expect(text()).toContain('Waiting to upload · 2');
    expect(text()).toContain('App notifications are blocked.');
    expect(text()).toContain('Reminders and web search stay separate.');
    expect(button('Authorize capture').props.disabled).toBe(true);
    await press('Consent to this capture scope');
    expect(button('Authorize capture').props.disabled).toBe(false);
    await press('Authorize capture');
    expect(writes).toEqual([['authorize_capture','capture-test',true]]);
  });
});

describe('capture retest',()=>{
  it.each(['unchanged','error'])('clears prior consent when the source test returns %s',async outcome=>{
    const {press,button,ports,resume,writes}=await launch();
    const retest=vi.spyOn(ports.capture,'requestSourceTest');
    if(outcome==='error')retest.mockRejectedValueOnce(Error('offline'));
    else retest.mockResolvedValueOnce(capture);
    await press('Consent to this capture scope');
    expect(button('Authorize capture').props.disabled).toBe(false);
    await press('Test selected source');
    expect(retest).toHaveBeenCalledTimes(1);
    expect(button('Consent to this capture scope').props.accessibilityState.checked).toBe(false);
    await resume();
    expect(button('Authorize capture').props.disabled).toBe(true);
    expect(writes).toEqual([]);
  });
});

describe('capture failure',()=>{
  it('clears consent after a listener interruption even if access returns',async()=>{
    const {press,button,ports,resume,writes}=await launch();
    await press('Consent to this capture scope');
    const readHealth=ports.capture.getRuntimeHealth;
    ports.capture.getRuntimeHealth=async()=>({...await readHealth(),listenerConnected:false,listenerPermission:'REVOKED'});
    await resume();
    expect(button('Authorize capture').props.disabled).toBe(true);
    expect(button('Consent to this capture scope').props.accessibilityState.checked).toBe(false);
    ports.capture.getRuntimeHealth=readHealth;
    await resume();
    expect(button('Authorize capture').props.disabled).toBe(true);
    expect(writes).toEqual([]);
  });
  it('renews a rejected permission only after a passed test and consent',()=>{
    const rejected={...capture,apiHealth:'Revoked',health:'NeedsRenewal'};
    expect(canAuthorize(rejected,true)).toBe(true);
    expect(canAuthorize(rejected,false)).toBe(false);
    expect(canAuthorize({...rejected,sourceTest:'NotRun'},true)).toBe(false);
  });
  it('asks for a new sign-in when the server refuses this phone',async()=>{
    const {text,button,ports,resume}=await launch();
    const readHealth=ports.capture.getRuntimeHealth;
    ports.capture.getSnapshot=ports.capture.refresh=async()=>({...capture,health:'SignInAgain',apiHealth:'OwnerSessionRequired'});
    ports.capture.getRuntimeHealth=async()=>({...await readHealth(),pairingRenewalRequired:true});
    await resume();
    expect(text()).toContain('Capture was not authorized. Sign out, then sign in again.');
    expect(button('Authorize capture').props.disabled).toBe(true);
  });
  it('rejects unknown and ambiguous account mappings',()=>{
    const other={...capture.profiles[0],accountId:'other'};
    for(const state of [{apiHealth:'unknown'},{profiles:[...capture.profiles,other]}]){
      expect(canAuthorize({...capture,...state},true)).toBe(false);
    }
  });
  it('does not announce active capture while disconnected',async()=>{
    const {text,ports,resume}=await launch();
    const readHealth=ports.capture.getRuntimeHealth;
    ports.capture.getSnapshot=ports.capture.refresh=async()=>({...capture,health:'Ready',consentRecorded:true});
    ports.capture.getRuntimeHealth=async()=>({...await readHealth(),listenerConnected:false});
    await resume();
    expect(text()).toContain('Listener disconnected');
    expect(text()).not.toContain('Notification capture is active.');
  });
});

describe('capture happy',()=>{
  const data=usePulseFixture();
  it('disables reminders and retains exactly one authorized alert for this account',async()=>{
    const {android}=data.clients();
    await android.read();
    for(const remindersDisabled of [false,true]){
      const review=await android.review({remindersDisabled});
      expect((await review.approve()).remindersDisabled).toBe(remindersDisabled);
    }
    const events=[event({sourceProfileId:'owner-profile',parserVersion:'v1'})];
    const response=await callRoute(data.env,routeRequest('/api/mobile/v1/alerts',{token:'capture-owner'},'POST',{events}));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({acks:[{eventId:events[0].eventId,status:'accepted'}]});
    const rows=await data.db.prepare('SELECT ledger_id,account_id,currency FROM device_source_scopes WHERE device_id=?').bind('owner-device').all();
    expect(rows.results).toEqual([{ledger_id:'personal',account_id:'owner-account',currency:'CAD'}]);
    expect(await data.db.prepare('SELECT ledger_id FROM alert_events').all()).toMatchObject({results:[{ledger_id:'personal'}]});
    android.close();
  });
});

describe('capture failure',()=>{
  const data=usePulseFixture();
  it('refuses finance reads and revoked uploads without data or authority changes',async()=>{
    const id={token:'capture-owner'};
    const read=await callRoute(data.env,routeRequest('/api/mobile/v1/ledger/snapshot',id));
    expect(read.status).toBe(401);
    expect(await read.text()).not.toContain('owner-account');
    await data.db.prepare("UPDATE capture_credentials SET revoked_at=CURRENT_TIMESTAMP WHERE id='owner-capture'").run();
    const events=[event({sourceProfileId:'owner-profile',parserVersion:'v1'})];
    const rejected=await callRoute(data.env,routeRequest('/api/mobile/v1/alerts',id,'POST',{events}));
    expect(rejected.status).toBe(401);
    expect(await data.db.prepare('SELECT count(*) AS n FROM alert_events').first()).toEqual({n:0});
    expect(await data.db.prepare("SELECT scope FROM capture_credentials WHERE id='owner-capture'").first()).toEqual({scope:'alerts:write'});
  });
});
