import {describe,expect,it,vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {handleAiApi} from '../worker/ai-http';
const context={userId:'owner',ledgerId:'personal'},env={secret:'ab'.repeat(32),origin:'https://ledger.example'};
function req(path:string,method='GET',body?:unknown) {return new Request('https://ledger.example/api/analysis'+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});}
describe('AI API',()=>{
  it('requires fresh provider approval after credential replacement or removal',async()=>{
    const f=createSqliteD1Fixture();
    const fetcher=vi.fn(async()=>Response.json({choices:[{message:{content:'analysis'}}]}));
    const call=async(path:string,method:string,body?:unknown,owner=context)=>{
      const result=await handleAiApi(req(path,method,body),{db:f.db,context:owner,root:'/api/analysis',env:{...env,fetcher}});
      if(!result) throw new Error('Expected an analysis route');
      return result;
    };
    const config={provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'private-key'};
    const settings=async()=>((await (await call('','GET')).json()) as {configurations:{revision:string;sharingConfirmed:boolean}[]}).configurations[0];
    try {
      await call('/configuration','PUT',config);
      const {revision,sharingConfirmed}=await settings();
      expect(sharingConfirmed).toBe(false);
      const selection={provider:'openai',configurationRevision:revision,from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger',confirmed:true,consentMode:'provider'};
      expect((await call('/run','POST',selection)).status).toBe(400);
      const confirmation={provider:'openai',configurationRevision:revision};
      expect((await call('/consent','POST',{...confirmation,configurationRevision:'stale'})).status).toBe(400);
      expect((await call('/consent','POST',{...confirmation,provider:'anthropic'})).status).toBe(400);
      expect((await call('/consent','POST',confirmation,{userId:'other',ledgerId:'personal'})).status).toBe(400);
      expect((await settings()).sharingConfirmed).toBe(false);
      expect((await call('/consent','POST',confirmation)).status).toBe(200);
      expect(await settings()).toMatchObject({revision,sharingConfirmed:true});
      expect((await call('/run','POST',{...selection,confirmed:false})).status).toBe(400);
      expect(fetcher).not.toHaveBeenCalled();
      expect((await call('/run','POST',selection)).status).toBe(200);
      expect(fetcher).toHaveBeenCalledOnce();
      await call('/configuration','PUT',{...config,credential:'replacement'});
      expect(await settings()).toMatchObject({revision:expect.not.stringMatching(revision),sharingConfirmed:false});
      const renewed={...selection,configurationRevision:(await settings()).revision};
      expect((await call('/run','POST',selection)).status).toBe(400);
      expect((await call('/run','POST',renewed)).status).toBe(400);
      expect(fetcher).toHaveBeenCalledOnce();
      expect((await call('/consent','POST',renewed)).status).toBe(200);
      expect((await call('/run','POST',renewed)).status).toBe(200);
      expect(fetcher).toHaveBeenCalledTimes(2);
      await call('/configuration/openai','DELETE');
      await call('/configuration','PUT',config);
      expect((await settings()).sharingConfirmed).toBe(false);
      await call('/configuration/openai','DELETE');
      await call('/configuration','PUT',{...config,sharingConfirmed:true});
      expect((await settings()).sharingConfirmed).toBe(true);
    }finally{f.close();}
  });
  it('manages credentials without exposing them and requires an explicit preview',async()=>{
    const f=createSqliteD1Fixture();try {
      const save=await handleAiApi(req('/configuration','PUT',{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'test',credential:'private-key'}),{db:f.db,context,root:'/api/analysis',env});
      expect(save?.status).toBe(200);
      const list=await handleAiApi(req(''),{db:f.db,context,root:'/api/analysis',env});
      expect(await list?.text()).not.toContain('private-key');
      const preview=await handleAiApi(req('/preview','POST',{provider:'openai',from:'2026-10-01',to:'2026-10-31',detail:false,mode:'ledger'}),{db:f.db,context,root:'/api/analysis',env});
      expect(await preview?.json()).toMatchObject({provider:'openai',model:'test',detail:false,configurationRevision:expect.any(String)});
      const remove=await handleAiApi(req('/configuration/openai','DELETE'),{db:f.db,context,root:'/api/analysis',env});
      expect(remove?.status).toBe(200);
    }finally{f.close();}
  });
});
