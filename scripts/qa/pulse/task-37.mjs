import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const cases={
  happy:['exactThresholdConsumesOnceAndDismissalCannotRearm','rebootUsesProvenUptimeAndDelayedWorkDeliversOnce',
    'noticeIsNeutralAndTapUsesOrdinaryLauncher','authenticatedTimePreservesAbsenceAcrossNormalReboots',
    'responseDateUsesOneReadAndIgnoresErrorResponses'],
  failure:['permissionResultCannotFollowSwitchEvenAfterReboot','ledgerOrLoginReplacementRetiresTheOldGrant',
    'returnDuringReadAndASecondShortVisitInvalidateOldWork','shortVisitDuringFinalWriteCancelsTheOldDelivery',
    'denialRevocationAndLogoutAreIndependentOfCapture','remoteDisableWinsOnReconnectAndAtDelivery',
    'stoppedProcessRelaunchAndLocalDisableRejectStaleJobs','malformedOrWrongOwnerPreferenceNeverAuthorizes',
    'clockRegressionCannotShortenTheAbsence','revokedGrantClearsBeforeTheWorkerCanCancelItself'],
};

function invoke(ctx,name,bin,args){
  const run=spawnSync(bin,args,{encoding:'utf8',timeout:300000,windowsHide:true});
  const log=[bin,...args,run.stdout,run.stderr,run.error?.message,'exit '+run.status].join('\n');
  writeFileSync(join(ctx.output,name+'.log'),log);
  ctx.check(name+' exit',run.status,0);
}

function settings(ctx,scenario){
  const report=join(ctx.output,'settings.json');
  const title='private reminder '+scenario;
  invoke(ctx,'settings',process.execPath,['node_modules/vitest/vitest.mjs','run','tests/pulse-settings.test.ts',
    '-t',title,'--reporter=json','--outputFile='+report]);
  const results=JSON.parse(readFileSync(report,'utf8')).testResults.flatMap(file=>file.assertionResults)
    .filter(test=>test.ancestorTitles.includes(title));
  ctx.check('settings scenario count',results.length,scenario==='happy'?2:4);
  for(const test of results)ctx.check(test.title,test.status,'passed');
}

function native(ctx,scenario){
  const args=['-p','android','--offline','--console=plain','--max-workers=2','--build-cache','-PaccountLanguageQaPort=65534',
    '-Pkotlin.compiler.execution.strategy=in-process',':app:testDebugUnitTest','--rerun','--tests','*.PrivateReminderTest'];
  if(process.platform==='win32')invoke(ctx,'gradle','cmd.exe',['/d','/c','android\\gradlew.bat',...args]);
  else invoke(ctx,'gradle','./android/gradlew',args);
  const name='TEST-com.lofuyu.borderledger.reminder.PrivateReminderTest.xml';
  const report=readFileSync(join('android/app/build/test-results/testDebugUnitTest',name),'utf8');
  writeFileSync(join(ctx.output,name),report);
  ctx.check('no skipped or failed native checks',/<(failure|error|skipped)\b/.test(report),false);
  const executed=Array.from(report.matchAll(/<testcase name="([^"]+)"/g),match=>match[1]);
  for(const expected of cases[scenario])ctx.check(expected,executed.filter(name=>name===expected).length,1);
}

function run(ctx,scenario){
  settings(ctx,scenario);
  native(ctx,scenario);
}
export const happy=ctx=>run(ctx,'happy');
export const failure=ctx=>run(ctx,'failure');
