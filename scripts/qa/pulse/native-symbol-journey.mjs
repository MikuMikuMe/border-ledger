import assert from 'node:assert/strict';
import {click} from '../../../mobile/qa/performance.mjs';
import {launch} from './native-baseline-device.mjs';
import {probeNodes} from './native-baseline.mjs';
import {target} from './native-controls.mjs';

function preview(ctx,ui,symbol) {
  assert(ui.has(ctx,/^Sephora$/)&&ui.has(ctx,/^−30\.00 CAD$/),'Draft was lost');
  assert(ui.has(ctx,new RegExp('^✓ '+symbol+'$')),'Unexpected preview: '+symbol);
}

async function chooser(ctx,ui,name,symbol) {
  await ui.press(ctx,/^Change category icon$/,name);
  preview(ctx,ui,symbol);
}

function buttons(ctx,done,reset) {
  const nodes=probeNodes(ctx.tree);
  const find=label=>nodes.find(n=>n['content-desc']===label);
  assert.equal(find('Done')?.enabled,String(done),'Unexpected Done state');
  assert.equal(Boolean(find('Use suggested icon')),reset,'Unexpected Reset state');
}

function returned(ctx) {
  const trigger=target(ctx.tree,ctx.screen,/^Change category icon$/);
  assert.equal(trigger.focused,'true','Trigger did not regain focus');
}

async function focusedOption(ctx,ui) {
  for(let i=0;i<7;i++){
    ui.key(ctx,'TAB');
    await ctx.pause(260);
    const focused=probeNodes(ctx.dump()).find(n=>n.focused==='true');
    if(focused?.class==='android.widget.RadioButton'&&focused.checked==='false'){
      await ui.observe(ctx,'option-focus');
      assert(probeNodes(ctx.tree).some(n=>n.focused==='true'&&n.checked==='false'&&n.class==='android.widget.RadioButton'));
      return;
    }
  }
  throw Error('No unselected option received keyboard focus');
}

async function noOp(ctx,ui) {
  buttons(ctx,false,false);
  await ui.press(ctx,/^Pump bottle$/,'unchanged');
  buttons(ctx,false,false);
  await ui.press(ctx,/^Droplet$/,'pending');
  buttons(ctx,true,true);
  await ui.press(ctx,/^Use suggested icon$/,'reverted');
  buttons(ctx,false,false);
  await focusedOption(ctx,ui);
  await ui.back(ctx,'focus-back');
  returned(ctx);
}

async function findIcon(ctx,ui,query,name) {
  ui.tap(ctx,/^Search icons$/);
  await ctx.pause(500);
  ctx.gesture('text',query);
  const open=await ui.observe(ctx,name+'-search');
  assert(open.ime,'Search keyboard missing');
  const result=await ui.back(ctx,name+'-results');
  assert(!result.ime&&ui.has(ctx,/^Search icons$/),'Keyboard Back lost icon chooser');
  assert(ctx.tree.includes('text="'+query+'"'),'Search query lost');
}

async function override(ctx,ui) {
  await noOp(ctx,ui);
  await chooser(ctx,ui,'search-start','Pump bottle');
  await findIcon(ctx,ui,'Dosificador','localized');
  assert.equal(target(ctx.tree,ctx.screen,/^Pump bottle$/).checked,'true');
  await ui.back(ctx,'localized-close');
  await chooser(ctx,ui,'manual-start','Pump bottle');
  await findIcon(ctx,ui,'Heart','icon');
  await ui.visit(ctx,/^Heart$/,'selected');
  preview(ctx,ui,'Heart');
  buttons(ctx,true,true);
  await ui.press(ctx,/^Done$/,'changed');
  returned(ctx);
  await chooser(ctx,ui,'persisted','Heart');
  buttons(ctx,false,true);
  await ui.press(ctx,/^Use suggested icon$/,'suggested');
  buttons(ctx,true,false);
  preview(ctx,ui,'Pump bottle');
  await ui.press(ctx,/^Done$/,'reset');
  returned(ctx);
  await chooser(ctx,ui,'reset-confirmed','Pump bottle');
  buttons(ctx,false,false);
}

async function english(ctx,ui) {
  const search=await ui.press(ctx,/^Choose category/,'search');
  assert(search.ime,'Missing category keyboard');
  ctx.gesture('text','Skin%sCare');
  await ui.observe(ctx,'typed');
  assert(ui.has(ctx,/^Skin Care$/)||ctx.tree.includes('text="Skin Care"'));
  if(ctx.ime())await ui.back(ctx,'typed-keyboard-closed');
  await ui.press(ctx,/^Create .*Skin Care/,'created');
  await chooser(ctx,ui,'pump','Pump bottle');
  await override(ctx,ui);
}

async function next(ctx,ui,id) {
  await ui.back(ctx,id+'-closed');
  await ui.press(ctx,/^Next synthetic draft$/i,id);
}

async function chinese(ctx,ui) {
  await ui.press(ctx,/^Next synthetic draft$/i,'seeded');
  await chooser(ctx,ui,'seeded-pump','Pump bottle');
  await override(ctx,ui);
  await ui.back(ctx,'seeded-return');
  ui.tap(ctx,/^Seeded category name$/);
  await ctx.pause(450);
  ui.key(ctx,'MOVE_END');
  ctx.gesture('text','x');
  const edited=await ui.observe(ctx,'edited');
  assert(edited.ime&&ctx.tree.includes('text="护肤x"'));
  await ui.back(ctx,'edited-return');
  await chooser(ctx,ui,'re-resolved','护');
}

async function fallback(ctx,ui) {
  await chinese(ctx,ui);
  await next(ctx,ui,'apple');
  await chooser(ctx,ui,'alternatives','A');
  buttons(ctx,false,false);
  for(const label of ['Basket','Laptop','Phone'])target(ctx.tree,ctx.screen,new RegExp('^'+label+'$'));
  await next(ctx,ui,'unknown');
  await chooser(ctx,ui,'initial','Q');
  buttons(ctx,false,false);
  await next(ctx,ui,'offline');
  await chooser(ctx,ui,'fallback','Phone');
  buttons(ctx,false,true);
}

export async function symbols(ctx,ui,adverse) {
  const button=await launch(ctx,/^Start symbol draft$/i);
  click(ctx,button);
  await ctx.pause(900);
  await ui.observe(ctx,'draft');
  assert(ui.has(ctx,/^Sephora · −30\.00 CAD$/));
  if(adverse)await fallback(ctx,ui);
  else await english(ctx,ui);
}
