import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {packageName} from './native-baseline.mjs';
import {target} from './native-controls.mjs';
import {visible} from './native-wave.mjs';
import {run as categories} from './native-wave-22.mjs';
import * as review from './task-28.mjs';

const actions='Actions for Archived bills';
const restore='Restore Archived bills';
const screen={width:720,height:1600,density:'Override density: 320'};

function hierarchy(labels){
  return labels.map((label,i)=>'<node package="'+packageName+'" content-desc="'+label+
    '" clickable="true" enabled="true" bounds="[10,'+i*130+'][610,'+(i*130+110)+']"/>').join('');
}

function archiveProbe(variant){
  const screens={
    more:['Categories, 4'],
    categories:['Manage Food','Manage Rent','Manage Transport','Manage Books','Move Transport','Removed categories (1)'],
    removed:[actions+' extra'],actions:[restore+' extra'],
    'restored-category':['Category restored.','Back to More'],
    returned:['Categories, 5'],reopened:['Manage Rent','Search categories'],
    search:['Search categories'],'restored-search':['Manage Archived bills'],
  };
  if(variant!=='wrong-actions')screens.removed.push(actions);
  if(variant!=='wrong-restore')screens.actions.push(restore);
  if(variant==='early-confirm')screens.actions.push('Delete permanently');
  const ctx={mode:'restore',screen,tree:hierarchy(['More'])};
  const trace=[];
  function advance(id,selection){
    trace.push({id,selection});
    ctx.tree=hierarchy(screens[id]);
  }
  const press=(id,pattern)=>advance(id,target(ctx.tree,screen,pattern)['content-desc']);
  const ui={press,seek:press,seen:pattern=>visible(ctx.tree,screen,pattern),snap:()=>{},perform:advanceText};
  function advanceText(id,action,value){
    assert.deepEqual([action,value],['text','Archived']);
    advance(id,value);
  }
  return {trace,run:()=>categories(ctx,ui)};
}

async function verifyArchive({check,output},variant,expectedError){
  const {trace,run}=archiveProbe(variant);
  try{
    if(expectedError)await assert.rejects(run,expectedError);
    else await run();
    const expected=['More','Categories, 4','Removed categories (1)'];
    if(variant!=='wrong-actions')expected.push(actions);
    if(!expectedError)expected.push(restore,'Back to More','Categories, 5','Search categories','Archived');
    check('Archive target sequence '+variant,trace.map(step=>step.selection),expected);
  }finally{
    writeFileSync(join(output,'archive-'+variant+'.json'),JSON.stringify(trace,null,2));
  }
}

export async function happy(ctx){
  await verifyArchive(ctx,'exact');
  await review.happy(ctx);
}

export async function failure(ctx){
  await verifyArchive(ctx,'wrong-actions',{message:'Missing /^Actions for Archived bills$/'});
  await verifyArchive(ctx,'wrong-restore',{message:'Missing /^Restore Archived bills$/'});
  await verifyArchive(ctx,'early-confirm',/!ui.seen\(confirm\)/);
  await review.failure(ctx);
}
