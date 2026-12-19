import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {text,assertShell} from './native-journey.mjs';
import {bounds,target} from './native-controls.mjs';
import {probeNodes} from './native-baseline.mjs';
import {scrollSwipe} from './native-wave.mjs';
import {checkHeader} from './native-wave-31.mjs';

const captions={
  en:['English','Settings','More options','Notification capture','Back to Settings'],
  cn:['简体中文','设置','更多选项','通知采集','返回设置'],
  tw:['繁體中文','設定','更多選項','通知採集','返回設定'],
  ja:['日本語','設定','その他のオプション','通知の取り込み','設定に戻る'],
  fr:['Français','Paramètres','Autres options','Capture des notifications','Revenir à Paramètres'],
  es:['Español','Configuración','Más opciones','Captura de notificaciones','Volver a Configuración'],
};

export function checkReturn(before,after){
  assert.equal(after?.bounds,before.bounds,'Settings scroll position changed');
  assert.equal(after.focused,'true','Settings trigger did not regain focus');
}

async function selectLanguage(ui,locale){
  await ui.press('more',/^More$/);
  await ui.seek('settings',/^Settings,/);
  if(locale==='en')return;
  await ui.seek('language',/^Language.+English$/);
  await ui.seek('translated',new RegExp('^'+captions[locale][0]+'$'));
  assert(ui.seen(new RegExp('^'+captions[locale][1]+'$')));
}

export function alignReturnTap(owner,row){
  if(!row)return null;
  const [left,top,right,bottom]=bounds(owner);
  if(bounds(row)[3]<bottom)return null;
  const x=Math.round((left+right)/2);
  return ['swipe',x,bottom-Math.round((bottom-top)*.15),x,Math.round((top+bottom)/2),500];
}

async function reveal(ctx,ui,trigger){
  for(let pass=1;pass<=24;pass++){
    const row=ui.seen(trigger);
    const owner=probeNodes(ctx.tree).find(n=>n.class==='android.widget.ScrollView'&&n.scrollable==='true');
    if(row){
      const adjustment=alignReturnTap(owner,row);
      if(adjustment)await ui.perform('aligned',...adjustment);
      return ui.press('capture',trigger);
    }
    await ui.perform('capture-scroll-'+pass,...scrollSwipe(ctx.tree));
  }
  throw Error('Missing capture control');
}

export async function inspect(ctx,ui){
  const locale=ctx.mode==='return-before'?'en':ctx.mode.slice(7);
  const [,settings,menu,title,back]=captions[locale];
  await selectLanguage(ui,locale);
  const trigger=new RegExp('^'+title+',');
  await reveal(ctx,ui,trigger);
  const last=ctx.stages.at(-2).id;
  const before=target(readFileSync(join(ctx.output,last+'.xml'),'utf8'),ctx.screen,trigger);
  const heading=ui.seen(new RegExp('^'+title+'$'));
  assert(heading,'Missing complete heading');
  checkHeader(heading,ui.find(new RegExp('^'+back+'$')),ui.find(new RegExp('^'+menu+'$')));
  await ui.back('returned');
  assert(ui.seen(new RegExp('^'+settings+'$')));
  const after=ui.seen(trigger);
  ctx.json('return.json',{locale,last,before,after:after??null});
  if(ctx.mode!=='return-before')checkReturn(before,after);
}


export function checkTab(nodes,active,keyboard){
  const labels=nodes.map(text);
  if(active!=='Pulse')assert(!labels.some(label=>/^(Quick look|Choose spending period,|Spending, Through)/.test(label)),'Hidden chart accessible');
  if(active!=='Activity')assert(!labels.some(label=>/^Open activity:/.test(label)),'Hidden activity accessible');
  if(!keyboard)return null;
  const focused=nodes.filter(node=>node.focused==='true');
  assert.equal(focused.length,1,'Missing unique keyboard focus');
  const [x,y,r,b]=bounds(focused[0]);
  assert(focused[0].enabled==='true'&&r>x&&b>y&&x>=0&&y>=0,'Focus not visible');
  return text(focused[0]);
}

export async function tabs(ctx,ui){
  const states=[];
  function observe(active,keyboard=false){
    assertShell(ctx.tree,ctx.screen,active);
    const focus=checkTab(probeNodes(ctx.tree),active,keyboard);
    states.push({stage:ctx.stages.at(-1).id,active,focus});
  }
  observe('Pulse');
  await ui.press('activity',/^Activity$/);
  observe('Activity');
  await ui.key('keyboard','TAB');
  observe('Activity',true);
  await ui.key('down','DPAD_DOWN');
  observe('Activity',true);
  if(ctx.ime())await ui.back('dismissed');
  for(const tab of ['Review','More','Pulse','Activity']){
    await ui.press('tab-'+tab.toLowerCase(),new RegExp('^'+tab+'$'));
    observe(tab);
  }
  ctx.json('focus.json',states);
}
