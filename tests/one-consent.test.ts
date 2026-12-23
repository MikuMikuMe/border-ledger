// The one consent for AI, on the server: which company it is for, what a new key does to it, and what withdrawing it stops.
import {beforeEach,describe,expect,it} from 'vitest';
import {usePulseFixture} from './helpers/pulse-preferences';
import {OWNER_LEDGER,SECOND_LEDGER} from './helpers/tenants';
import {previewAiAnalysis} from '../worker/ai-analysis';
import {listAiConfigurations,readAiConsent,readAiSharing,removeAiConfiguration,saveAiConfiguration,setAiSharing} from '../worker/ai-store';

const fixture=usePulseFixture();
const endpoints={openai:'https://api.openai.com/v1/chat/completions',deepseek:'https://api.deepseek.com/chat/completions'};
type Company=keyof typeof endpoints;
const saveKey=(provider:Company,{credential='key-1',model='model-1'}={})=>
  saveAiConfiguration(fixture.db,OWNER_LEDGER,{provider,endpoint:endpoints[provider],model,credential},{secret:'ab'.repeat(32),appOrigin:'https://ledger.example'});
const configuration=async(provider:Company)=>(await listAiConfigurations(fixture.db,OWNER_LEDGER)).find(item=>item.provider===provider)!;
async function share(provider:Company,merchantSummary:boolean,transactionDetails=merchantSummary){
  const {web}=fixture.clients();
  await web.read();
  const {revision}=await configuration(provider);
  await (await web.review({sharing:{provider,configurationRevision:revision,merchantSummary,transactionDetails}})).approve();
}
const detailed=(provider:Company)=>previewAiAnalysis(fixture.db,OWNER_LEDGER,{provider,from:'2026-10-01',to:'2026-10-31',detail:true,mode:'ledger'});
const allowed=(provider:Company)=>readAiConsent(fixture.db,OWNER_LEDGER,provider);
beforeEach(async()=>{await saveKey('openai');await saveKey('deepseek');});

describe('the monthly analysis with payments',()=>{
  it('needs the consent for the company that it uses, not for another one',async()=>{
    await expect(detailed('openai')).rejects.toThrow('sharing is disabled');
    await share('openai',true);
    expect((await detailed('openai')).detail).toBe(true);
    await expect(detailed('deepseek')).rejects.toThrow('sharing is disabled');
    expect([(await configuration('openai')).detailsAllowed,(await configuration('deepseek')).detailsAllowed]).toEqual([true,false]);
  });
  it('is not allowed by half a consent',async()=>{
    for(const half of [{merchant:true,details:false},{merchant:false,details:true}]){
      await share('openai',half.merchant,half.details);
      await expect(detailed('openai')).rejects.toThrow('sharing is disabled');
    }
  });
  it('still takes the old switch of the Android version released before the one consent',async()=>{
    await setAiSharing(fixture.db,OWNER_LEDGER,true);
    expect((await detailed('openai')).detail).toBe(true);
    expect(await allowed('openai')).toBe(false);
  });
});

describe('a new key or model',()=>{
  it.each([['key',{credential:'key-2'}],['model',{model:'model-2'}]])('keeps the consent when the %s changes at the same company',async(_name,change)=>{
    await share('openai',true);
    const before=await configuration('openai');
    await saveKey('openai',change);
    const after=await configuration('openai');
    expect(after.revision).not.toBe(before.revision);
    expect(after).toMatchObject({sharingConfirmed:true,detailsAllowed:true});
    expect(await allowed('deepseek')).toBe(false);
  });
  it('asks again after half a consent, after a withdrawal and after the key was removed',async()=>{
    await share('openai',true,false);
    await saveKey('openai');
    expect(await allowed('openai')).toBe(false);
    await share('openai',true);await share('openai',false);
    await saveKey('openai');
    expect(await allowed('openai')).toBe(false);
    await share('openai',true);
    await removeAiConfiguration(fixture.db,OWNER_LEDGER,'openai');
    await saveKey('openai');
    expect(await configuration('openai')).toMatchObject({sharingConfirmed:false,detailsAllowed:false});
  });
  it('does not bring back a consent that was withdrawn while the key was being saved',async()=>{
    await share('openai',true);
    const {batch}=fixture.db;
    fixture.db.batch=async statements=>{fixture.db.batch=batch;await share('openai',false);return fixture.db.batch(statements);};
    await saveKey('openai');
    expect(await configuration('openai')).toMatchObject({sharingConfirmed:false,detailsAllowed:false});
  });
});

describe('withdrawing it',()=>{
  it('also stops what the older switches allowed, and only for this person',async()=>{
    await setAiSharing(fixture.db,OWNER_LEDGER,true);await setAiSharing(fixture.db,SECOND_LEDGER,true);
    await share('openai',true);
    expect((await configuration('openai')).sharingConfirmed).toBe(true);
    await share('openai',false);
    expect(await configuration('openai')).toMatchObject({sharingConfirmed:false,detailsAllowed:false});
    expect([await readAiSharing(fixture.db,OWNER_LEDGER),await readAiSharing(fixture.db,SECOND_LEDGER)]).toEqual([false,true]);
    await expect(detailed('openai')).rejects.toThrow('sharing is disabled');
  });
});
