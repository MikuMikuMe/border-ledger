// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {lazyView} from '../src/lazy-view';

let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  host=document.body.appendChild(document.createElement('div'));
  root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());host.remove();vi.unstubAllGlobals();});
const Screen=({name}:{name:string})=>createElement('button',null,name);
const press=()=>act(async()=>host.querySelector('button')!.click());

describe('lazy views',()=>{
  it('renders a preloaded screen in the first commit, without a loading message',async()=>{
    const load=vi.fn(async()=>Screen),View=lazyView(load),onLoaded=vi.fn();
    await View.preload();
    act(()=>root.render(createElement(View,{name:'Budget',onLoaded})));
    expect(host.textContent).toBe('Budget');
    expect(load).toHaveBeenCalledOnce();
    expect(onLoaded).not.toHaveBeenCalled();
  });
  it('announces loading, then restores focus only once the screen exists',async()=>{
    let finish!:(view:typeof Screen)=>void;
    const View=lazyView(()=>new Promise<typeof Screen>(resolve=>{finish=resolve;}));
    const onLoaded=vi.fn(()=>expect(host.textContent).toBe('Wealth'));
    act(()=>root.render(createElement(View,{name:'Wealth',onLoaded})));
    expect(host.querySelector('[role=status]')).toBeTruthy();
    expect(onLoaded).not.toHaveBeenCalled();
    await act(async()=>finish(Screen));
    expect(onLoaded).toHaveBeenCalledOnce();
    act(()=>root.render(createElement(View,{name:'Wealth again',onLoaded})));
    expect(onLoaded).toHaveBeenCalledOnce();
  });
  it('recovers from a failed file and offers a reload after a second failure',async()=>{
    const load=vi.fn<()=>Promise<typeof Screen>>().mockRejectedValueOnce(Error('offline')).mockResolvedValue(Screen);
    const View=lazyView(load);
    await act(async()=>root.render(createElement(View,{name:'Accounts'})));
    expect(host.querySelector('[role=alert]')?.textContent).toContain('This page could not load.');
    await press();
    expect(host.textContent).toBe('Accounts');

    const Missing=lazyView<{name:string}>(async()=>{throw Error('released');});
    await act(async()=>root.render(createElement(Missing,{name:'Accounts'})));
    expect(host.querySelector('button')?.textContent).toBe('Retry');
    await press();
    expect(host.querySelector('button')?.textContent).toBe('Reload page');
  });
});
