import assert from 'node:assert/strict';

export const seed=()=>/^Synthetic ledger 50 \d{4}-\d\d-\d\d [a-f\d]{8}$/i;
const quick=/^Quick look$/;
const privacy=/^AI and privacy/;

export function checkPreference(ui,changed) {
  assert.equal(ui.find(/^Chart$/).checked,String(!changed));
  assert.equal(ui.find(quick).checked,String(changed));
}

async function preference(ui) {
  await ui.press('more',/^More$/);
  await ui.seek('settings',/^Settings/);
  checkPreference(ui,false);
  await ui.press('quick',quick);
  checkPreference(ui,true);
  await ui.back('away');
  await ui.seek('reopened',/^Settings/);
  checkPreference(ui,true);
}

async function memory(ctx,ui) {
  await ui.seek('privacy',privacy);
  await ui.seek('why',/^Why this\?/);
  const explanation=/You chose this|You approved a suggestion/;
  if(!ui.seen(explanation))await ui.perform('reason','swipe',400,1380,400,865,420);
  assert(ui.seen(explanation));
  await ui.seek('edit',/^Edit$/);
  await ui.seek('monthly',/^Monthly summaries$/);
  assert.equal(ui.find(/^Monthly summaries$/).checked,'true');
  await ui.press('saved',/^Save preference$/);
  if(ctx.mode==='dark')await ui.perform('saved-visible','swipe',450,660,450,1230,480);
  assert(ui.seen(/^Monthly summaries$/)&&!ui.seen(/^Weekly summaries$/));
}

async function languages(ui) {
  await ui.press('more',/^More$/);
  await ui.seek('settings',/^Settings/);
  await ui.press('quick',quick);
  checkPreference(ui,true);
  const choices=[
    ['fr','Français','Graphique','Aperçu'],['es','Español','Gráfico','Vista rápida'],
    ['ja','日本語','グラフ','ひと目で確認'],['cn','简体中文','图表','速览'],
    ['tw','繁體中文','圖表','速覽'],['en','English','Chart','Quick look'],
  ];
  let language='English';
  for(const [key,next,chart,quickLabel] of choices){
    await ui.seek('language-'+key,new RegExp('.+'+language+'$'));
    await ui.seek(key,new RegExp('^'+next+'$'));
    if(!ui.seen(new RegExp('^'+chart+'$')))await ui.perform(key+'-top','swipe',420,650,420,1460,440);
    assert.equal(ui.find(new RegExp('^'+chart+'$')).checked,'false');
    assert.equal(ui.find(new RegExp('^'+quickLabel+'$')).checked,'true');
    language=next;
  }
}

async function consent(ui) {
  await ui.seek('forget',/^Forget$/);
  assert(ui.seen(/Monthly summaries/));
  await ui.press('removed',/^Confirm removal$/);
  assert(!ui.seen(/^Monthly summaries$/));
  await ui.seek('sharing',/^Merchant summaries/);
  assert(ui.seen(/OpenAI/));
  await ui.press('confirmed',/^Confirm sharing$/);
  assert.equal(ui.find(/^Merchant summaries/).checked,'true');
}

export async function run(ctx,ui) {
  if(ctx.mode==='languages')return languages(ui);
  await preference(ui);
  await memory(ctx,ui);
  if(ctx.mode==='light')await consent(ui);
}
