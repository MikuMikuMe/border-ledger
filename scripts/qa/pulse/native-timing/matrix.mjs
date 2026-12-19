import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {assess,displayMovement} from './report.mjs';

const flows=['tabs','picker','scroll','spending','activity','recurring'];
const tasks=['activity-tab','review-tab','more-tab','spending-tab','picker-open','picker-query',
  'picker-query-complete','picker-return','activity-scroll','spending-refresh','activity-refresh','recurring-refresh'];
const fields=['expected','attempted','count','errors','missing','unmatched','median','p95','worst'];
const read=file=>JSON.parse(readFileSync(file,'utf8'));

export function validateMatrix(runs){
  const expected=[50,500,3001].flatMap(size=>['normal','slow','offline'].map(profile=>size+'-'+profile));
  assert.deepEqual(runs.map(run=>run.rows+'-'+run.profile).sort(),expected.sort(),'Missing or duplicate stratum');
  for(const run of runs){
    assert.equal(run.loops,0,'Pilot count');
    assert.deepEqual(run.flows,flows,'Partial scenario list');
    for(const key of ['sources','serial','apk'])assert.deepEqual(run[key],runs[0][key],key);
  }
}

function stratum(root,id){
  assert(/^[a-z0-9-]+$/.test(id));
  const dir=join(root,id);
  const run=read(join(dir,'before','run.json'));
  const after=read(join(dir,'after','run.json'));
  const report=read(join(dir,'report.json'));
  for(const key of ['id','rows','profile','loops','serial','apk','flows','sources'])assert.deepEqual(run[key],after[key],key);
  for(const key of ['rows','profile','loops'])assert.equal(run[key],report[key],key);
  assert.equal(run.id,id);
  assert.deepEqual(Object.keys(report.tasks),tasks);
  return {run,report};
}

function statistics(row,result){
  for(const metric of ['feedback','content','release']){
    const measurement=result[metric];
    for(const side of ['before','after']){
      for(const field of fields)row[[metric,side,field].join('_')]=measurement[side][field];
    }
    for(const field of ['median','p95','worst']){
      row[metric+'_ratio_'+field]=measurement.ratio?.[field]??null;
      row[metric+'_deltaMs_'+field]=measurement.deltaMs?.[field]??null;
    }
  }
}

function motion(row,result){
  for(const side of ['before','after']){
    const surface=result.motion[side];
    const window=result.mainWindow[side];
    const columns={frames:surface.frames,missed:surface.missed,missedPct:surface.missedPct,
      dropped:surface.dropped,frozen:surface.frozen,frameP95:surface.durations.p95,worstFrame:surface.durations.slowest,
      displayFrames:surface.display.frames,displayMissed:surface.display.missed,displayMissedPct:surface.display.missedPct,
      windowFrames:window.frames,windowMissedPct:window.missedPct,windowCallbacksLost:window.lostCallbacks,
      windowFrozen:window.frozen,meanScanMs:result.stages[side].meanScanMs};
    for(const [key,value] of Object.entries(columns))row[side+'_'+key]=value;
  }
}

function summarize({run,report}){
  return Object.entries(report.tasks).map(([name,result])=>{
    const gates=assess(name,result);
    assert.deepEqual(gates,result.gates);
    const row={attempt:run.id,rows:run.rows,profile:run.profile,task:name,valid:result.valid,environmentIssue:result.environmentIssue,passed:gates.passed,
      responseGate:gates.feedback,contentGate:gates.content,frameGate:gates.frames,worseTails:gates.worseTails.join(' + ')};
    row.displayFrameGate=displayMovement(result);
    row.displayThresholds=[result.valid,!result.environmentIssue,gates.feedback,row.displayFrameGate,
      ['verified','offline, no new revision'].includes(gates.content)].every(Boolean);
    statistics(row,result);
    motion(row,result);
    return row;
  });
}

function csv(rows){
  const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  return [Object.keys(rows[0]),...rows.map(Object.values)].map(fields=>fields.map(quote).join(',')).join('\n')+'\n';
}

function main([root,...ids]){
  const pairs=ids.map(id=>stratum(root,id));
  const runs=pairs.map(pair=>pair.run);
  validateMatrix(runs);
  const rows=pairs.flatMap(summarize);
  const {sources,serial,apk}=runs[0];
  const summary={sources,serial,apk,ids,scenarioCount:rows.length,passed:rows.filter(row=>row.passed).length,rows};
  summary.displayThresholds=rows.filter(row=>row.displayThresholds).length;
  writeFileSync(join(root,'matrix.csv'),csv(rows));
  writeFileSync(join(root,'matrix.json'),JSON.stringify(summary,null,2));
  console.log('Display-based thresholds met',summary.displayThresholds,'of',summary.scenarioCount);
  console.log('Conservative timing gates passed',summary.passed,'of',summary.scenarioCount);
  if(summary.passed!==summary.scenarioCount)process.exitCode=1;
}

if(import.meta.main)main(process.argv.slice(2));
