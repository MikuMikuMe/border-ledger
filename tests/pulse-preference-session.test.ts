import {describe,expect,it,vi} from 'vitest';
import {provider,remember,sharing,usePulseFixture,weekly} from './helpers/pulse-preferences';
import {mobilePulsePreferences} from '../mobile/src/features/pulse/preferences';

const fixture=usePulseFixture();
const {request,install,clients}=fixture;
describe('Pulse preferences happy',()=>{
  it('syncs explicit flags and saved questions while preserving money on Forget',async()=>{
    await install();
    const {web,android}=clients();
    await web.read();
    await (await web.review({defaultScreen:'quick_look'})).approve();
    await (await web.review({sharing:{...sharing,transactionDetails:true}})).approve();
    await (await web.review({sharing})).approve();
    await (await web.review({remindersDisabled:false})).approve();
    const saved=await (await web.review({remember:remember.remember})).approve();
    const itemId=saved.memory[0].itemId;
    const question={...remember.remember,origin:'approved' as const,
      value:{type:'question',question:'leader',period:'month'} as const};
    const next=await (await web.review({remember:question})).approve();
    expect(next).toMatchObject({defaultScreen:'quick_look',sharing:[sharing],remindersDisabled:false});
    expect(await android.read()).toEqual(next);
    const used=await (await android.review({useItem:itemId})).approve();
    expect(used.memory.find(item=>item.itemId===itemId)).toMatchObject({lastUsedAt:expect.any(Number),origin:'explicit'});
    const one=await (await android.review({itemId})).approve();
    expect(one.memory).toMatchObject([question]);
    expect(await web.read()).toEqual(one);
    const cleared=await (await web.review({clearAll:true})).approve();
    expect(cleared).toMatchObject({memory:[],forgetGeneration:2,sharing:[sharing],defaultScreen:'quick_look'});
    expect(await clients().android.read()).toEqual(cleared);
    expect(await fixture.db.prepare("SELECT count(*) AS n,sum(amount_minor) AS total FROM transactions WHERE ledger_id='personal'").first())
      .toEqual({n:2,total:-200});
  });
});
describe('Pulse preferences failure',()=>{
  it('clears cached context on reconnect and rejects an offline Android edit',async()=>{
    await install();
    const {web,android,connect}=clients();
    await web.read();
    await (await web.review({sharing})).approve();
    await (await web.review({learningPaused:false})).approve();
    const saved=await (await web.review({remember:remember.remember})).approve();
    const itemId=saved.memory[0].itemId;
    await android.read();
    android.noteInterest('cafes');
    expect(android.interest()).toBe('cafes');
    expect(await android.forPreview(itemId,provider)).toEqual(weekly);
    const stale=await android.review({remember:{...remember.remember,itemId,value:{type:'summary',frequency:'monthly'}}});
    connect(false);
    await (await web.review({itemId})).approve();
    connect(true);
    await expect(stale.approve()).rejects.toThrow('mobile 409');
    expect(await android.read()).toMatchObject({memory:[],forgetGeneration:1});
    expect(android.interest()).toBeNull();
    expect(await android.forPreview(itemId,provider)).toBeNull();
    expect(await fixture.db.prepare('SELECT count(*) AS n FROM pulse_memory').first()).toEqual({n:0});
  });
  it('cannot claim offline erasure or restore data on a switched account',async()=>{
    const {web,android,connect,switchOwner}=clients();
    await android.read();
    android.noteInterest('cafes');
    expect(android.interest()).toBeNull();
    await (await android.review({remember:remember.remember})).approve();
    const pending=await android.review({clearAll:true});
    connect(false);
    await expect(pending.approve()).rejects.toThrow('offline');
    expect((await web.read()).memory).toHaveLength(1);
    connect(true);
    switchOwner();
    await expect(android.read()).rejects.toThrow();
    await expect(android.review({clearAll:true})).rejects.toThrow();
    expect((await web.read()).memory).toHaveLength(1);
  });
  it('rejects a false successful erasure with a newer revision but intact memory',async()=>{
    const {web}=clients();
    await web.read();
    const saved=await (await web.review({remember:remember.remember})).approve();
    const android=mobilePulsePreferences({async executePulse(body){
      const payload=JSON.parse(body);
      if(payload.operation==='forget'){
        return JSON.stringify({version:1,operation:'forget',settings:{...saved,revision:saved.revision+1}});
      }
      return (await request('owner',payload)).text();
    }});
    await android.read();
    const review=await android.review({clearAll:true});
    await expect(review.approve()).rejects.toThrow();
    expect((await web.read()).memory).toHaveLength(1);
  });
});

describe('Pulse preferences happy',()=>{
  it('keeps interests local until the one day boundary or a pause',async()=>{
    const {web,android}=clients();
    await android.read();
    await (await android.review({learningPaused:false})).approve();
    const start=Date.now();
    const clock=vi.spyOn(Date,'now').mockReturnValue(start);
    android.noteInterest('cafes');
    clock.mockReturnValue(start+86399999);
    expect(android.interest()).toBe('cafes');
    clock.mockReturnValue(start+86400000);
    expect(android.interest()).toBeNull();
    clock.mockRestore();
    android.noteInterest('cafes');
    expect((await web.read()).memory).toEqual([]);
    expect(web.interest()).toBeNull();
    await (await web.review({learningPaused:true})).approve();
    await android.read();
    expect(android.interest()).toBeNull();
  });
  it('edits a typed preference then reopens the original Chart default',async()=>{
    const {web,android}=clients();
    await web.read();
    const saved=await (await web.review({remember:remember.remember})).approve();
    const itemId=saved.memory[0].itemId;
    await android.read();
    const revised={...remember.remember,itemId,value:{type:'trend',topic:'groceries'} as const};
    await (await android.review({remember:revised})).approve();
    await (await android.review({defaultScreen:'quick_look'})).approve();
    await (await android.review({defaultScreen:'chart'})).approve();
    expect(await clients().web.read()).toMatchObject({defaultScreen:'chart',memory:[{...revised,revision:2}]});
  });
});

describe('Pulse preferences failure',()=>{
  it('excludes old credentials expired interests and unapproved providers',async()=>{
    await install();
    const {web,android}=clients();
    await web.read();
    const saved=await (await web.review({remember:remember.remember})).approve();
    const id=saved.memory[0].itemId;
    expect(await android.forPreview(id,provider)).toBeNull();
    await (await web.review({sharing})).approve();
    expect(await android.forPreview(id,provider)).toEqual(weekly);
    expect(await android.forPreview(id,{...provider,provider:'anthropic'})).toBeNull();
    await fixture.db.prepare("UPDATE ai_credentials SET ciphertext='new-key'").run();
    expect(await android.forPreview(id,provider)).toBeNull();
    await fixture.db.prepare("UPDATE pulse_memory SET created_at=unixepoch()-2,expires_at=unixepoch()-1").run();
    expect((await android.read()).memory).toEqual([]);
    await expect(android.review({remember:{...remember.remember,itemId:id}})).rejects.toThrow('mobile 409');
  });
  it('discards in flight reads and staged approvals after sign out',async()=>{
    const {web,android}=clients();
    await web.read();
    const pending=await web.review({defaultScreen:'quick_look'});
    const late=web.read();
    web.close();
    web.close();
    await expect(late).rejects.toThrow();
    await expect(pending.approve()).rejects.toThrow();
    expect(await android.read()).toMatchObject({revision:1,defaultScreen:'chart'});
  });
});

describe('Pulse preferences failure',()=>{
  it.each([
    {reason:'an older revision',revision:2,forgetGeneration:1,offline:true},
    {reason:'an older deletion generation',revision:4,forgetGeneration:0,offline:true},
    {reason:'a replay before Forget',revision:2,forgetGeneration:0,offline:false},
  ])('keeps forgotten memory out of previews after $reason',async stale=>{
    const {web}=clients();
    await web.read();
    await (await web.review({learningPaused:false})).approve();
    const cleared=await (await web.review({clearAll:true})).approve();
    expect(cleared).toMatchObject({revision:3,forgetGeneration:1});
    const item={...remember.remember,itemId:'sample',revision:1,createdAt:remember.remember.expiresAt-3600,lastUsedAt:null};
    const replay={...cleared,revision:stale.revision,forgetGeneration:stale.forgetGeneration,memory:[item],sharing:[sharing]};
    let mode='current';
    const android=mobilePulsePreferences({async executePulse(body){
      if(mode==='offline') throw new Error('offline');
      if(mode==='replay') return JSON.stringify({version:1,operation:'read',settings:replay});
      return (await request('owner',JSON.parse(body))).text();
    }});
    expect(await android.read()).toEqual(cleared);
    android.noteInterest('cafes');
    expect(android.interest()).toBe('cafes');
    if(stale.offline){
      mode='offline';
      await expect(android.read()).rejects.toThrow('offline');
    }
    mode='replay';
    await expect(android.forPreview('sample',provider)).rejects.toThrow();
    expect(android.interest()).toBeNull();
    await expect(android.read()).rejects.toThrow();
    await expect(android.review({clearAll:true})).rejects.toThrow();
    mode='current';
    expect(await android.read()).toEqual(cleared);
  });
  it('rejects an edit acknowledgement from before the last deletion',async()=>{
    const {web}=clients();
    await web.read();
    const cleared=await (await web.review({clearAll:true})).approve();
    const android=mobilePulsePreferences({async executePulse(body){
      const payload=JSON.parse(body);
      if(payload.operation!=='edit') return (await request('owner',payload)).text();
      const saved={...cleared,revision:cleared.revision+1,forgetGeneration:0,defaultScreen:'quick_look'};
      return JSON.stringify({version:1,operation:'edit',settings:saved});
    }});
    expect(await android.read()).toEqual(cleared);
    const proposed=await android.review({defaultScreen:'quick_look'});
    await expect(proposed.approve()).rejects.toThrow();
    await expect(proposed.approve()).rejects.toThrow();
    expect(await android.read()).toEqual(cleared);
  });
});

describe('Pulse preferences failure',()=>{
  it('retires a session on an owner change even if an edit was rejected',async()=>{
    const android=mobilePulsePreferences({async executePulse(body){
      const payload=JSON.parse(body);
      if(payload.operation==='edit'){
        const {settings}=await (await request('second',{version:1,operation:'read'})).json();
        return JSON.stringify({version:1,operation:'edit',settings});
      }
      return (await request('owner',payload)).text();
    }});
    await android.read();
    const staged=await android.review({defaultScreen:'quick_look'});
    await expect(staged.approve()).rejects.toThrow();
    await expect(android.read()).rejects.toThrow();
    expect((await clients().android.read()).userId).toBe('owner');
  });
});
