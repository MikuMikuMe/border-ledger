// One consent, once: when the card comes, what it does, and that nothing is sent twice or without it.
import {describe,expect,it,vi} from 'vitest';
import {askConfig,askServer,consentRow,spoken} from './helpers/ask-server';
import {february,march,prior,report,today} from './fixtures/pulse-chart';
import type {ChartSelection} from '../shared/chart-evidence';
import {AskThread} from '../shared/ask-thread';
import {askCopy} from '../shared/i18n/ask';
import {localeTags} from '../shared/i18n/locales';
import {askRequests} from '../shared/pulse-operations';
import {chartSeries} from '../shared/spending-series';

const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const read=async(scope:ChartSelection)=>scope.from===march.from?chartSeries(report(march,today),march):chartSeries(report(february,prior),february);
type Server=ReturnType<typeof askServer>;
const open=(server:Server,config:{provider:'openai';revision:string;model:string}=askConfig)=>
  new AskThread({identity,evidence:{selection:march,periodKey:'month'},config},{read,send:server.send},()=>{});
const question='Should I eat out tonight?';
const oneQuestion=['preview text','confirm'];

describe('the first question for the AI',()=>{
  it('shows the card, sends nothing before the yes, and then saves it and sends the question at once',async()=>{
    const server=askServer(identity,{allowed:false}),thread=open(server);
    thread.edit(question);
    await thread.send();
    expect(thread).toMatchObject({card:{question},draft:'',outgoing:question,status:null});
    expect(server.steps()).toEqual(['read']);
    await thread.allow();
    expect(server.settings.sharing).toEqual([consentRow()]);
    expect(server.asked).toHaveLength(1);
    expect(server.asked[0].ask).toMatchObject({question,lookups:true,merchantSummary:true,transactionDetails:true});
    expect(thread).toMatchObject({card:null,status:'done',outgoing:''});
  });
  it('goes straight through from then on, also on the next visit',async()=>{
    const server=askServer(identity,{allowed:false}),thread=open(server);
    await thread.send(question);
    await thread.allow();
    const before=server.steps().length;
    await thread.send('And for the cinema?');
    expect(server.steps().slice(before)).toEqual(oneQuestion);
    const next=open(server);
    await next.open();
    await next.send(question);
    expect([next.card,next.turns.length,server.asked.length]).toEqual([null,1,3]);
  });
  it('gives the question back after "Not now", saves nothing, and asks again the next time',async()=>{
    const server=askServer(identity,{allowed:false}),thread=open(server);
    await thread.send(question);
    thread.decline();
    expect(thread).toMatchObject({card:null,draft:question,outgoing:''});
    await thread.send();
    expect(thread.card).not.toBeNull();
    expect(new Set(server.steps())).toEqual(new Set(['read']));
  });
  it.each(['preview edit','edit'])('keeps the card and sends nothing when saving fails at "%s"',async step=>{
    const server=askServer(identity,{allowed:false}),thread=open(server);
    await thread.send(question);
    server.fail(step);
    await thread.allow();
    expect(thread).toMatchObject({card:{question,failed:true},outgoing:question,turns:[]});
    expect(server.asked).toEqual([]);
    await thread.allow();
    expect([thread.card,server.asked.length]).toEqual([null,1]);
  });
  it('saves and sends once for two taps on the card',async()=>{
    const server=askServer(identity,{allowed:false}),thread=open(server);
    await thread.send(question);
    await Promise.all([thread.allow(),thread.allow()]);
    expect(server.steps().filter(step=>['edit','confirm'].includes(step))).toEqual(['edit','confirm']);
  });
  it('tells the company, the facts, the real number of requests and where to switch it off, in every language',()=>{
    const texts=localeTags.map(locale=>askCopy(locale).consent('OpenAI').lines.join(' '));
    expect(new Set(texts).size).toBe(localeTags.length);
    for(const text of texts){expect(text).toContain('OpenAI');expect(text).toContain(String(askRequests));expect(text).not.toMatch(/[{}]/);}
    expect(texts[0]).toMatch(/amounts, dates, shops, payments, budget, bills, income and cash.*charge.*Settings/);
  });
});

describe('a person who already allowed it',()=>{
  it('never sees the card while the settings are still being read',async()=>{
    const server=askServer(identity),thread=open(server);
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;}),answer=server.send.getMockImplementation()!;
    server.send.mockImplementationOnce(async body=>{await held;return answer(body);});
    const opening=thread.open();
    const sending=thread.send(question);
    await vi.waitFor(()=>expect(server.send).toHaveBeenCalledOnce());
    expect(thread.card).toBeNull();
    release();
    await Promise.all([opening,sending]);
    expect([thread.card,server.asked.length]).toEqual([null,1]);
    expect(server.steps()).toEqual(['read',...oneQuestion]);
  });
  it('hears that the settings could not be read, without a card, and can ask again',async()=>{
    const server=askServer(identity),thread=open(server);
    server.fail('read');
    thread.edit(question);
    await thread.send();
    expect(thread).toMatchObject({card:null,status:'settings',draft:question,turns:[]});
    await thread.send();
    expect(server.asked).toHaveLength(1);
  });
  it('is asked again only after withdrawing it in Settings',async()=>{
    const server=askServer(identity),thread=open(server);
    await thread.open();
    await thread.send(question);
    server.settings.sharing=[{...consentRow(),merchantSummary:false,transactionDetails:false}];server.settings.revision++;
    await thread.recheck();
    await thread.send('And now?');
    expect(thread.card).toMatchObject({question:'And now?'});
    expect(server.asked).toHaveLength(1);
  });
  it('sees the card, not an endless error, when the server refuses because it was withdrawn a moment ago',async()=>{
    const server=askServer(identity),thread=open(server);
    await thread.send(question);
    server.settings.sharing=[];
    server.fail('preview text');
    await thread.send('And now?');
    expect(thread).toMatchObject({status:'failed',draft:'And now?'});
    await thread.send();
    expect(thread.card).toMatchObject({question:'And now?'});
  });
  it('is not asked by a consent for another key, and is served by the renewed one',async()=>{
    const server=askServer(identity),next={...askConfig,revision:'c2'};
    const thread=open(server,next);
    await thread.send(question);
    expect(thread.card).not.toBeNull();
    server.settings.sharing=[consentRow('c2')];
    const renewed=open(server,next);
    await renewed.send(question);
    expect([renewed.card,server.asked.length]).toEqual([null,1]);
  });
  it('is never mixed up with another person who signs in',async()=>{
    const server=askServer({userId:'someone',ledgerId:'else'}),thread=open(server);
    await thread.send(question);
    expect(thread).toMatchObject({card:null,status:'scope',turns:[]});
    expect(server.asked).toEqual([]);
  });
});

describe('one question, one charge',()=>{
  it('sends one question for two quick taps, and the second tap does not stop it',async()=>{
    const server=askServer(identity),thread=open(server);
    thread.edit(question);
    const first=thread.press();
    void thread.press();
    await first;
    expect([server.asked.length,thread.turns.length,thread.status]).toEqual([1,1,'done']);
  });
  it('sends one question for Enter twice',async()=>{
    const server=askServer(identity),thread=open(server);
    thread.edit(question);
    await Promise.all([thread.send(),thread.send()]);
    expect(server.asked).toHaveLength(1);
  });
  it('stops with the same button a moment later',async()=>{
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;});
    const server=askServer(identity,{answer:async()=>{await held;return spoken('Late');}}),thread=open(server);
    thread.edit(question);
    const done=thread.send();
    await vi.waitFor(()=>expect(thread.status).toBe('waiting'));
    const now=vi.spyOn(Date,'now').mockReturnValue(Date.now()+1000);
    void thread.press();
    now.mockRestore();
    release();
    await done;
    expect(thread).toMatchObject({status:'stopped',draft:question,turns:[]});
  });
  it('does not repeat a question whose reply was lost',async()=>{
    const server=askServer(identity),thread=open(server);
    server.fail('confirm');
    await thread.send(question);
    await thread.recheck();
    expect(thread).toMatchObject({status:'unknown',draft:question});
    expect(server.steps().filter(step=>step==='confirm')).toHaveLength(1);
  });
});

describe('what goes to the AI',()=>{
  it('explains with the AI also what the device answered with a number',async()=>{
    const server=askServer(identity),thread=open(server);
    await thread.send('What changed?');
    expect(server.asked).toEqual([]);
    await thread.explain('What changed?');
    expect(server.asked.map(change=>change.ask!.question)).toEqual(['What changed?']);
    expect(thread.turns.map(turn=>turn.explanation)).toEqual([undefined,'Rail rose.']);
  });
  it('sends a question that only looked like one the device knows',async()=>{
    const server=askServer(identity),thread=open(server);
    for(const text of ['How much at the airport?','without the hotel in Rome'])await thread.send(text);
    expect(server.asked.map(change=>change.ask!.question)).toEqual(['How much at the airport?','without the hotel in Rome']);
  });
  it('keeps a question about a period on the device, with a key too',async()=>{
    const server=askServer(identity),thread=open(server);
    thread.edit('What did I spend?');
    await thread.send();
    expect([server.send.mock.calls.length,thread.turns[0].answer.total]).toEqual([0,19500]);
  });
});
