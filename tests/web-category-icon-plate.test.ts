// @vitest-environment jsdom
import {describe,it,expect,onTestFinished,vi} from 'vitest';import {act,createElement} from 'react';import {createRoot} from 'react-dom/client';
import type {IconEditorProps} from '../shared/icon-chooser';
import {LanguageSync} from '../shared/i18n/sync';
import {WebLanguageProvider} from '../src/i18n/web-language';
import {browserLanguagePorts} from '../src/i18n/web-language-ports';
import {ledgerSession} from '../src/domain/api';
import {CategoryIcon} from '../src/components/CategoryIcon';
import {localeTags,type Locale} from '../shared/i18n/locales';
import {iconCopy} from '../shared/icon-copy';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
const generateLabel='Generate an icon';
const previewLabel='Preview before you use it';
async function render(props:IconEditorProps,deviceLanguage:Locale='en'){
  const el=document.createElement('div');
  document.body.append(el);
  const root=createRoot(el);
  const lang=document.documentElement.lang;
  const controller=new LanguageSync({...browserLanguagePorts(),deviceLanguage});
  onTestFinished(()=>{
    act(()=>root.unmount());
    el.remove();
    document.documentElement.lang=lang;
  });
  const children=createElement(CategoryIcon,props);
  await act(async()=>root.render(createElement(WebLanguageProvider,{controller,children})));
  return el;
}

function expectGenerate(dialog:HTMLDialogElement,language:Locale='en'){
  const text=iconCopy(language);
  const button=dialog.querySelector('button.icon-primary')!;
  expect(button.querySelector('strong')?.textContent).toBe(text(generateLabel));
  expect(button.querySelector('small')?.textContent).toBe(text(previewLabel));
  expect(button.getAttribute('aria-label')??button.textContent).toContain(text(generateLabel));
}

async function click(button:HTMLButtonElement){
  await act(async()=>button.click());
}

async function openChooser(save:()=>Promise<void>,locale:Locale='en'){
  const request=vi.fn().mockRejectedValue(new Error('Unexpected icon request'));
  const binding=vi.spyOn(ledgerSession,'bind').mockReturnValue(request);
  onTestFinished(()=>{
    binding.mockRestore();
    expect(request).not.toHaveBeenCalled();
  });
  const el=await render({
    category:{name:'Skin Care',categoryId:'skin'},merchant:'Sephora',
    amountLabel:'−30.00 CAD',disabled:false,save,
  },locale);
  const trigger=el.querySelector<HTMLButtonElement>('.category-icon-trigger')!;
  expect(trigger).toBeTruthy();
  await click(trigger);
  const dialog=el.querySelector('dialog')!;
  expect(dialog).toBeTruthy();
  const done=dialog.querySelector<HTMLButtonElement>('.category-icon-done')!;
  expect(done.textContent).toBe(iconCopy(locale)('Done'));
  expect(done.disabled).toBe(true);
  return {dialog,done};
}

async function selectDroplet(dialog:HTMLDialogElement,done:HTMLButtonElement){
  const droplet=dialog.querySelector<HTMLButtonElement>('button[aria-label="Droplet"]')!;
  expect(droplet).toBeTruthy();
  await click(droplet);
  expect(done.disabled).toBe(false);
  expect(dialog.textContent).toContain('Droplet');
}

async function submitDroplet(save:()=>Promise<void>){
  const {dialog,done}=await openChooser(save);
  await selectDroplet(dialog,done);
  await click(done);
  expect(save).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledWith({categoryId:'skin',revision:0,key:'drop'});
  expect(dialog.isConnected).toBeTruthy();
  return {dialog,done};
}

describe('plate category icon chooser (web)',()=>{
  it('shows Generate with preview subtitle and plate header affordances',async()=>{
    const {dialog}=await openChooser(vi.fn());
    for(const label of ['Preview in Activity','Sephora','Skin Care','−30.00 CAD','Back','Suggested','Pump bottle']){
      expect(dialog.textContent).toContain(label);
    }
    expectGenerate(dialog);
    expect(dialog.querySelector('.category-icon-back')?.getAttribute('aria-label')).toBe('Back');
    expect(dialog.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1);
    expect(dialog.querySelector('.category-generate-chevron')?.getAttribute('aria-hidden')).toBe('true');
    expect(dialog.querySelector('.category-generate-sparkle')?.getAttribute('aria-hidden')).toBe('true');
  });
  it('puts Done in a sticky footer after the picker, not the header',async()=>{
    const {dialog,done}=await openChooser(vi.fn());
    const footer=dialog.querySelector('.category-icon-footer')!;
    expect(footer).toBeTruthy();
    expect(footer.contains(done)).toBe(true);
    expect(dialog.querySelector('.category-icon-header')?.contains(done)).toBe(false);
    // The footer follows the catalog in reading order so it stays reachable
    // while scrolling the icon sections.
    const catalog=dialog.querySelector('.category-icon-options');
    expect(Boolean(catalog && footer.compareDocumentPosition(catalog) & Node.DOCUMENT_POSITION_PRECEDING)).toBe(true);
  });
  it('discards a local preview on Escape without saving',async()=>{
    const save=vi.fn();
    const {dialog,done}=await openChooser(save);
    await selectDroplet(dialog,done);
    await act(async()=>{dialog.dispatchEvent(new Event('cancel',{cancelable:true,bubbles:true}));});
    expect(dialog.isConnected).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
  it('keeps the dialog open when Done fails to save',async()=>{
    const save=vi.fn().mockRejectedValue(new Error('offline'));
    const {dialog}=await submitDroplet(save);
    expect(dialog.textContent).toContain('Could not save. Go back and refresh categories.');
    expectGenerate(dialog);
  });
  it('keeps the dialog open while Done is pending and closes only on success',async()=>{
    let release!:()=>void;
    const save=vi.fn(()=>new Promise<void>(resolve=>{release=resolve;}));
    const {dialog,done}=await submitDroplet(save);
    expect(done.disabled).toBe(true);
    expect(done.textContent).toBe('Saving…');
    await act(async()=>release());
    expect(dialog.isConnected).toBeFalsy();
  });
  it('keeps parent fallback tile when category has no id',async()=>{
    const el=await render({category:{name:'Juno'},parent:{name:'Coffee'},disabled:false,save:vi.fn()});
    expect(el.querySelector('.category-tile')).toBeTruthy();
    expect(el.querySelector('.category-icon-trigger')).toBeFalsy();
  });
  it.each(localeTags)('localizes the primary Generate action in %s',async locale=>{
    const {dialog}=await openChooser(vi.fn(),locale);
    expectGenerate(dialog,locale);
    const subtitle=iconCopy(locale)(previewLabel);
    expect(subtitle).toBeTruthy();
    if(locale==='en')expect(subtitle).toBe(previewLabel);
    else expect(subtitle).not.toBe(previewLabel);
  });
});
