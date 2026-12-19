import assert from 'node:assert/strict';
import {click} from '../../../mobile/qa/performance.mjs';
import {movie,serial} from './native-baseline-device.mjs';
import {packageName,selectNode,verifyAccount,verifyPlacement} from './native-baseline.mjs';

function tap(ctx,pattern) {
  const node=selectNode(ctx.tree,pattern,ctx.screen);
  ctx.actions.push({label:String(pattern),at:performance.now(),bounds:node.bounds});
  ctx.json('actions.json',ctx.actions);
  click(ctx,node);
  ctx.tree=ctx.dump();
}

function move(ctx) {
  tap(ctx,/^More$/);
  tap(ctx,/^Categories(?:$|,)/);
  ctx.capture('categories',ctx.tree);
  tap(ctx,/^Manage Rent$/);
  tap(ctx,/^Move Rent$/);
  tap(ctx,/^Move Rent to Food$/);
  ctx.capture('placement',ctx.tree);
  tap(ctx,/^Move Rent inside Food$/);
  ctx.capture('moved',ctx.tree);
}

function persist(ctx) {
  tap(ctx,/^Back to More$/);
  tap(ctx,/^Categories(?:$|,)/);
  if(ctx.tree.includes('Collapse Food'))tap(ctx,/^Collapse Food$/);
  verifyPlacement(ctx.tree,false,ctx.screen);
  tap(ctx,/^Expand Food$/);
  verifyPlacement(ctx.tree,true,ctx.screen);
  ctx.capture('move-persisted',ctx.tree);
  tap(ctx,/^Manage Rent$/);
  tap(ctx,/^Move Rent$/);
  tap(ctx,/^Move Rent to Top level$/);
}

function restore(ctx) {
  tap(ctx,/^Search categories$/);
  ctx.gesture('text','Rent');
  if(ctx.ime())ctx.gesture('keyevent','KEYCODE_BACK');
  ctx.tree=ctx.dump();
  tap(ctx,/^Manage Rent$/);
  tap(ctx,/^More actions for Rent$/);
  tap(ctx,/^Remove Rent$/);
  ctx.capture('confirm',ctx.tree);
  tap(ctx,/^Remove$/i);
  ctx.capture('removed',ctx.tree);
  tap(ctx,/^Restore Rent$/);
  selectNode(ctx.tree,/^Manage Rent$/,ctx.screen);
  assert(!ctx.tree.includes('Restore Rent'),'Rent still removed');
  ctx.capture('restored',ctx.tree);
}

function account(ctx) {
  tap(ctx,/^Add transaction$/);
  if(ctx.tree.includes('Enter manually'))tap(ctx,/^Enter manually$/);
  assert(ctx.tree.includes('content-desc="Amount"'),'Draft did not open');
  if(ctx.ime()){
    ctx.gesture('tap',ctx.screen.width*.16,ctx.screen.height*.974);
    ctx.tree=ctx.dump();
    assert(!ctx.ime(),'Keyboard stayed visible');
  }
  const selected=/^Account, Example Bank · Everyday$/;
  ctx.capture('draft',ctx.tree);
  tap(ctx,selected);
  ctx.capture('choices',ctx.tree);
  ctx.json('account.json',verifyAccount(ctx.tree,ctx.screen));
  tap(ctx,/^Back$/);
  selectNode(ctx.tree,selected,ctx.screen);
  ctx.capture('unchanged',ctx.tree);
  tap(ctx,/^Close$/);
}

export async function directJourney(ctx,scenario) {
  const recordings=[];
  ctx.actions=[];
  try{
    const stages=scenario==='account'?[account]:[move,persist,restore];
    for(const stage of stages){
      await movie(ctx,stage.name,()=>stage(ctx));
      recordings.push(stage.name+'.mp4');
    }
    ctx.json('manifest.json',{serial,package:packageName,scenario,seed:ctx.identity,recordings,result:'pass'});
  }catch(error){
    ctx.capture('incomplete',ctx.tree);
    throw error;
  }
}
