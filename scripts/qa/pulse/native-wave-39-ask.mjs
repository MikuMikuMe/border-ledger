import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {probeNodes} from './native-baseline.mjs';
import {verifyRevision} from './native-wave-39-revisions.mjs';
import {scrollSwipe} from './native-wave.mjs';

function shortSwipe(ctx){
  const [action,x,y,,to]=scrollSwipe(ctx.tree);
  return [action,x,y,x,Math.round(y-(y-to)/3),480];
}

const question=/^Question about this spending$/;

export function reviewState(ui,ready){
  assert.equal(Boolean(ui.seen(/^Search once$/)),ready,'Unexpected approval');
  assert.equal(Boolean(ui.seen(/^Review search$/)),!ready,'Unexpected review state');
}

async function reveal(ctx,ui,state){
  const label=state==='approved'?/^Search once$/:/^Review search$/;
  for(let n=1;n<=5&&!ui.seen(label);n++){
    await ui.perform(state+'-'+n,...shortSwipe(ctx));
  }
  reviewState(ui,state==='approved');
}

async function publicDraft(ctx,ui){
  await ui.perform('align-lookup',...shortSwipe(ctx));
  await ui.press('lookup',/^Look up a shop$/);
  await ui.seek('name',/^Public shop name$/);
  await ui.perform('shop','text','Page%sOne');
  await ui.back('shop-draft');
  await ui.seek('regions',/^Choose a region$/);
  await ui.seek('region',/^Canada$/);
  await ui.seek('preview',/^Review search$/);
  await reveal(ctx,ui,'approved');
  await ui.press('options',/^More options$/);
  await ui.press('refreshed',/^Refresh$/i);
  await reveal(ctx,ui,'withdrawn');
}

function checkRefresh(ctx){
  const read=id=>readFileSync(join(ctx.output,'ask-your-ledger'+id+'.xml'),'utf8');
  const xml={initial:read(''),pull:read('-pull'),menu:read('-action')};
  for(const screen of Object.values(xml)){
    const input=probeNodes(screen).find(node=>question.test(node['content-desc']));
    assert.equal(input?.text,'Private visit','Question lost');
  }
  ctx.json('retained-draft.json',verifyRevision('ask-your-ledger',xml));
}

export async function checkAsk(ctx,ui,refresh){
  await ui.seek('ask',/^Ask your ledger,/);
  await ui.seek('question',question);
  await ui.perform('typed','text','Private%svisit');
  await ui.back('ask-your-ledger');
  await refresh(ctx,ui,'ask-your-ledger','Ask your ledger');
  checkRefresh(ctx);
  await publicDraft(ctx,ui);
}
