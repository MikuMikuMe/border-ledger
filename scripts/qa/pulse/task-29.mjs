import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const nativeCases={
  happy:['offlineWeChatQueueReopensAndUploadsOnce','firstPairingNeedsNoExistingCaptureCredential',
    'onlyNewMatchingVerifiedWeChatEvidenceCanEnablePairing','refreshRetainsAnUnchangedBoundSourceWithoutReauthorizingIt'],
  failure:['listenerLossPausesQueuedWorkUntilAccessReturns','revokedWhilePendingCannotAcknowledgeOrReplayForAnotherOwner',
    'captureGrantCannotReadFinance','revokingAccessDuringPairingDiscardsTheResponse','revokedListenerInvalidatesEvidenceUntilAnotherSourceTest'],
};

function invoke(ctx,name,bin,args){
  const cwd=name==='gradle'?'android':'.';
  const result=spawnSync(bin,args,{cwd,encoding:'utf8',timeout:300000,windowsHide:true});
  writeFileSync(join(ctx.output,name+'.log'),[bin,...args,result.stdout,result.stderr,result.error?.message,'exit '+result.status].join('\n'));
  ctx.check(name+' exit',result.status,0);
}

function native(ctx,scenario){
  const args=['--offline','--no-daemon','--console=plain','--max-workers=1','-PaccountLanguageQaPort=65534',
    '-Pkotlin.compiler.execution.strategy=in-process',':app:testDebugUnitTest','--rerun',
    '--tests','*.CapturePulseTest','--tests','*.CaptureOnboardingCoordinatorTest'];
  if(process.platform==='win32')invoke(ctx,'gradle','cmd.exe',['/d','/c','gradlew.bat',...args]);
  else invoke(ctx,'gradle','./gradlew',args);
  const cases=[];
  for(const suite of ['capture.CapturePulseTest','auth.CaptureOnboardingCoordinatorTest']){
    const file='TEST-com.lofuyu.borderledger.'+suite+'.xml';
    const report=readFileSync(join('android/app/build/test-results/testDebugUnitTest',file),'utf8');
    writeFileSync(join(ctx.output,file),report);
    ctx.check('native suite has no errors failures or skips '+cases.length,/<(failure|error|skipped)\b/.test(report),false);
    cases.push(...Array.from(report.matchAll(/<testcase name="([^"]+)"/g),match=>match[1]));
  }
  for(const name of nativeCases[scenario])ctx.check(name,cases.includes(name),true);
}

function run(ctx,scenario){
  const report=join(ctx.output,'capture.json');
  invoke(ctx,'vitest',process.execPath,['node_modules/vitest/vitest.mjs','run','tests/pulse-capture.test.ts',
    '-t','capture '+scenario,'--reporter=json','--outputFile='+report]);
  const tests=JSON.parse(readFileSync(report,'utf8')).testResults.flatMap(file=>file.assertionResults)
    .filter(test=>test.ancestorTitles.includes('capture '+scenario));
  ctx.check('all capture route and view cases ran',tests.length,scenario==='happy'?3:4);
  for(const [index,test] of tests.entries())ctx.check('capture contract '+(index+1),test.status,'passed');
  native(ctx,scenario);
}

export const happy=ctx=>run(ctx,'happy');
export const failure=ctx=>run(ctx,'failure');
