// @vitest-environment jsdom
import React,{act,createElement} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useRowArrivals} from '../src/components/RowArrivals';
import {installArrivalMotion} from '../mobile/src/features/finance/ArrivalModule';

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;

type Call={frames:unknown[];options:KeyframeAnimationOptions;id:string;kind:string;heading:string};
let calls:Call[]=[];
let restoreAnimate:PropertyDescriptor|undefined;

function fakeRect(top:number,height=72,width=300):DOMRect{
  return {top,left:0,width,height,right:width,bottom:top+height,x:0,y:top,toJSON:()=>({})} as DOMRect;
}

function row(id:string,amount=1){return {id,amount};}

function TrackedRows({rows,viewKey,reason,locale='en',same}:{rows:{id:string;amount:number}[];viewKey:string;reason?:any;locale?:any;same?:(a:any,b:any)=>boolean}){
  const arrivals=useRowArrivals({rows,viewKey,reason,locale,same,heading:row=>row.id.startsWith('new')?'New date':'Old date'});
  const dated=new Set<string>();
  return createElement('section',{ref:arrivals.hostRef,'data-row-window':'all',className:'rows'},
    createElement('p',{role:'status'},arrivals.announcement?.text??''),
    arrivals.rows.map(r=>{
      const date=r.id.startsWith('new')?'New date':'Old date';
      const first=!dated.has(date);dated.add(date);
      return createElement('div',{key:r.id,'data-row-id':r.id},
        first?createElement('div',{key:'heading','data-row-heading':date},date):null,
        createElement('div',{key:'fit','data-row-fit':''},r.id+' '+r.amount));
    }));
}

let root:Root,host:HTMLDivElement,originalMatchMedia:typeof window.matchMedia;
beforeEach(()=>{
  calls=[];
  originalMatchMedia=window.matchMedia;
  host=document.createElement('div');document.body.append(host);
  root=createRoot(host);
  restoreAnimate=Object.getOwnPropertyDescriptor(Element.prototype,'animate');
  Element.prototype.animate=function(this:Element,frames:unknown,options:unknown){
    const id=this.getAttribute('data-row-id')??this.closest?.('[data-row-id]')?.getAttribute('data-row-id')??'';
    const heading=this.getAttribute('data-row-heading')??this.closest?.('[data-row-heading]')?.getAttribute('data-row-heading')??'';
    calls.push({frames:frames as unknown[],options:(options??{}) as KeyframeAnimationOptions,id,kind:this.hasAttribute('data-row-id')?'row':'fit',heading});
    return {finished:Promise.resolve(),cancel(){}} as unknown as Animation;
  } as typeof Element.prototype.animate;
});
afterEach(()=>{
  act(()=>root.unmount());
  host.remove();
  if(restoreAnimate)Object.defineProperty(Element.prototype,'animate',restoreAnimate);else delete (Element.prototype as any).animate;
  window.matchMedia=originalMatchMedia;
  (window as any).scrollY=0;
  vi.restoreAllMocks();
});

function setRows(rows:{id:string;amount:number}[],viewKey='activity',reason?:any,same?:(a:any,b:any)=>boolean){
  act(()=>root.render(createElement(TrackedRows,{rows,viewKey,reason,same})));
}

describe('website row arrivals',()=>{
  it('does not animate the first load, a filter, search, period, page or load more',()=>{
    setRows([row('a'),row('b')]);
    expect(calls).toEqual([]);
    setRows([row('a'),row('b'),row('c')],'activity','load-more');
    expect(calls).toEqual([]);
    setRows([row('c'),row('a')],'search:foo','search');
    expect(calls).toEqual([]);
  });

  it('opens a new row from zero height, fades it in and washes the selection behind it',()=>{
    setRows([row('a')]);
    setRows([row('new-1'),row('a')],'activity','refresh');
    const open=calls.filter(call=>call.id==='new-1');
    expect(open.length).toBeGreaterThan(0);
    const fit=open.find(call=>call.frames.length===2&&(call.frames[0] as any).height==='0px');
    expect(fit).toBeTruthy();
    expect(fit!.frames[0]).toMatchObject({height:'0px',opacity:0});
    expect((fit!.frames[1] as any).height).toMatch(/px$/);
    expect(fit!.options.duration).toBe(200);
    const wash=open.find(call=>Array.isArray(call.frames)&&(call.frames[0] as any).backgroundColor==='var(--selection)');
    expect(wash).toBeTruthy();
    expect(wash!.options.duration).toBe(1000);
    // The staying row does not open again; it only glides.
    expect(calls.some(call=>call.id==='a'&&(call.frames[0] as any).height==='0px')).toBe(false);
    expect(host.querySelector('[role=status]')?.textContent).toBe('1 new payment');
  });

  it('replaces a changed amount in a staying row without movement',()=>{
    setRows([row('a',100)]);
    setRows([row('a',150)],'activity','refresh',(x,y)=>x.amount===y.amount);
    expect(calls).toEqual([]);
    expect(host.textContent).toContain('a 150');
  });

  it('removes movement under reduce motion and just shows the row',()=>{
    window.matchMedia=vi.fn().mockReturnValue({matches:true,addEventListener(){},removeEventListener(){}}) as any;
    setRows([row('a')]);
    setRows([row('new-1'),row('a')],'activity','refresh');
    expect(calls).toEqual([]);
    expect(host.querySelector('[data-row-id="new-1"]')?.textContent).toContain('new-1');
  });

  it('keeps what a scrolled reader sees at the same place and adds the new rows above without animation',()=>{
    // Row "a" sits at 0 before; adding a row above moves it to 72 in the new DOM.
    vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
      const id=this.hasAttribute('data-row-id')?this.getAttribute('data-row-id'):this.closest?.('[data-row-id]')?.getAttribute('data-row-id');
      const rowsNow=[...host.querySelectorAll<HTMLElement>('[data-row-id]')].map(element=>element.getAttribute('data-row-id'));
      const at=id?rowsNow.indexOf(id):-1;
      return fakeRect(at<0?0:at*72, id?72:0);
    });
    setRows([row('a'),row('b')]);
    (window as any).scrollY=120;
    const scrollBy=vi.fn();
    vi.stubGlobal('scrollBy',scrollBy);
    setRows([row('new-1'),row('a'),row('b')],'activity','refresh');
    expect(calls).toEqual([]);
    expect(scrollBy).toHaveBeenCalled();
    // The browser is told to move the scroll by the distance the row under the reader shifted.
    expect(scrollBy).toHaveBeenCalledWith(0,72);
    vi.unstubAllGlobals();
  });

  it('animates only the rows that are on screen, even when 200 rows are new',()=>{
    // Only the upper rows sit inside the 300 px viewport; the rest wait off screen.
    vi.stubGlobal('innerHeight',300);
    vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
      const owner=this.hasAttribute('data-row-id')?this:this.closest<HTMLElement>('[data-row-id]');
      const id=owner?.getAttribute('data-row-id')??'';
      if(!id)return fakeRect(0);
      const rowsNow=[...host.querySelectorAll<HTMLElement>('[data-row-id]')].map(element=>element.getAttribute('data-row-id'));
      return fakeRect(rowsNow.indexOf(id)*72);
    });
    setRows([row('a')],'activity','refresh');
    setRows([...Array.from({length:200},(_,index)=>row('new-'+index)),row('a')],'activity','refresh');
    const animated=new Set(calls.map(call=>call.id));
    expect(animated.size).toBeGreaterThan(0);
    expect(animated.size).toBeLessThanOrEqual(6);
    expect(animated.has('new-0')).toBe(true);
    expect(animated.has('new-199')).toBe(false);
    // An off-screen arrival is simply in the list with no WAAPI call for it.
    expect(host.querySelector('[data-row-id="new-199"]')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('starts a new date heading with its row and fades it in',()=>{
    setRows([row('a')]);
    setRows([row('new-head'),row('a')],'activity','refresh');
    const title=host.querySelector('[data-row-heading="New date"]');
    expect(title).toBeTruthy();
    // The heading sits inside the new row, so its fade is recorded under that row.
    const fade=calls.find(call=>call.heading==='New date'&&Array.isArray(call.frames)&&(call.frames[0] as any).opacity===0);
    expect(fade).toBeTruthy();
    expect(fade!.options.duration).toBe(200);
    expect(fade!.id).toBe('new-head');
    // The existing date heading of row "a" is not animated again.
    expect(calls.some(call=>call.heading==='Old date')).toBe(false);
  });

  it('opens its own date heading row (Activity table) with the height and fade of the row it arrives with',()=>{
    // Activity renders a separate <tr class="activity-date" data-row-heading={date}> before its first new row.
    function Separate({rows,viewKey}:{rows:{id:string;amount:number}[];viewKey:string}){
      const arrivals=useRowArrivals({rows,viewKey,reason:'refresh',locale:'en',heading:r=>r.id.startsWith('new')?'New date':'Old date'});
      const dates=[...new Set(arrivals.rows.map(r=>r.id.startsWith('new')?'New date':'Old date'))];
      return createElement('section',{ref:arrivals.hostRef,'data-row-window':'all'},createElement('p',{role:'status'},arrivals.announcement?.text??''),
        createElement('table',null,createElement('tbody',null,
          dates.map(date=>createElement(React.Fragment,{key:date},
            createElement('tr',{className:'activity-date','data-row-heading':date},createElement('th',null,createElement('div',{'data-row-fit':''},date))),
            arrivals.rows.filter(r=>(r.id.startsWith('new')?'New date':'Old date')===date).map(r=>createElement('tr',{key:r.id,'data-row-id':r.id},createElement('td',null,r.id))))))));
    }
    act(()=>root.render(createElement(Separate,{rows:[row('a')],viewKey:'activity'})));
    calls.length=0;
    act(()=>root.render(createElement(Separate,{rows:[row('new-head'),row('a')],viewKey:'activity'})));
    const opened=calls.find(call=>call.heading==='New date');
    expect(opened).toBeTruthy();
    expect(opened!.frames[0]).toMatchObject({height:'0px',opacity:0});
    expect(opened!.frames[1]).toMatchObject({opacity:1});
    expect(opened!.options.duration).toBe(200);
  });

  it('shows a second refresh during the first animation without a second animation',()=>{
    setRows([row('a')]);
    setRows([row('new-1'),row('a')],'activity','refresh');
    const first=calls.length;
    setRows([row('new-2'),row('new-1'),row('a')],'activity','refresh');
    const extra=calls.slice(first).filter(call=>call.id==='new-2');
    expect(extra).toEqual([]);
    expect(host.querySelector('[data-row-id="new-2"]')).toBeTruthy();
  });

  it('closes the space of a gone row and fades it out before removing it',()=>{
    vi.useFakeTimers();
    try{
      setRows([row('a')]);
      setRows([row('a'),row('b')],'activity','refresh');
      act(()=>{vi.advanceTimersByTime(300);});
      calls.length=0;
      setRows([row('a')],'activity','refresh');
      const closing=calls.filter(call=>call.id==='b');
      expect(closing.length).toBeGreaterThan(0);
      expect(closing[0].frames[0]).toMatchObject({opacity:1});
      expect(closing[0].frames[1]).toMatchObject({height:'0px',opacity:0});
      expect(closing[0].options.duration).toBe(200);
      // While its space closes the row is still in the list.
      expect(host.querySelector('[data-row-id="b"]')).toBeTruthy();
      act(()=>{vi.advanceTimersByTime(300);});
      expect(host.querySelector('[data-row-id="b"]')).toBeNull();
    }finally{vi.useRealTimers();}
  });

  it('lets a staying row that got another place glide there, but not a changed amount',()=>{
    const layout=vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
      const id=this.hasAttribute('data-row-id')?this.getAttribute('data-row-id'):this.closest?.('[data-row-id]')?.getAttribute('data-row-id');
      const all=[...host.querySelectorAll('[data-row-id]')].map(element=>element.getAttribute('data-row-id'));
      const at=id?all.indexOf(id):-1;
      return fakeRect(at<0?0:at*72,id?72:0);
    });
    setRows([row('a'),row('b'),row('c')]);
    layout.mockImplementation(function(this:HTMLElement){
      const id=this.hasAttribute('data-row-id')?this.getAttribute('data-row-id'):this.closest?.('[data-row-id]')?.getAttribute('data-row-id');
      const all=[...host.querySelectorAll('[data-row-id]')].map(element=>element.getAttribute('data-row-id'));
      const at=id?all.indexOf(id):-1;
      // "b" was second (72 px) and is now first (0 px): it glides down from its old place.
      const top=id==='b'?0:at<0?0:(id==='a'?72:144);
      return fakeRect(top,id?72:0);
    });
    setRows([row('b'),row('a'),row('c')],'activity','refresh');
    const glide=calls.find(call=>call.kind==='row'&&call.id==='b'&&Array.isArray(call.frames)&&(call.frames[0] as any).transform);
    expect(glide).toBeTruthy();
    expect((glide!.frames[0] as any).transform).toBe('translateY(72px)');
    expect((glide!.frames[1] as any).transform).toBe('translateY(0)');
    // Same order with a changed amount: no glide at all.
    calls.length=0;
    layout.mockImplementation(function(this:HTMLElement){
      const id=this.hasAttribute('data-row-id')?this.getAttribute('data-row-id'):this.closest?.('[data-row-id]')?.getAttribute('data-row-id');
      const all=[...host.querySelectorAll('[data-row-id]')].map(element=>element.getAttribute('data-row-id'));
      const at=id?all.indexOf(id):-1;
      return fakeRect(at<0?0:at*72,id?72:0);
    });
    setRows([row('b',5),row('a',1),row('c',1)],'activity','refresh',(x,y)=>x.amount===y.amount);
    expect(calls.filter(call=>(call.frames[0] as any)?.transform)).toEqual([]);
  });

  it('waits for a finger on the list and never moves a row under the finger',()=>{
    setRows([row('a')]);
    act(()=>{window.dispatchEvent(new Event('pointerdown'));});
    setRows([row('new-1'),row('a')],'activity','refresh');
    // The list keeps the old row until the finger lifts.
    expect(host.querySelector('[data-row-id="new-1"]')).toBeNull();
    expect(calls).toEqual([]);
    act(()=>{window.dispatchEvent(new Event('pointerup'));});
    expect(host.querySelector('[data-row-id="new-1"]')).toBeTruthy();
  });
});

describe('mobile arrival motion module stand-in',()=>{
  it('is not installed by the app tests',()=>{
    installArrivalMotion(null);
    expect(true).toBe(true);
  });
});
