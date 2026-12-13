import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {parseArgs, promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'

import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { startLanguageFixture } from './qa/account-language-server.mjs'

const {values} = parseArgs({options:{web:{type:'boolean'}, android:{type:'boolean'}, both:{type:'boolean'},evidence:{type:'string'}}})
assert(values.evidence && [values.web,values.android,values.both].filter(Boolean).length===1,
  'Provide --evidence <directory> and exactly one of --web, --android or --both')
const directory=resolve(values.evidence)
await mkdir(directory,{recursive:true})
const save=(name,value)=>writeFile(join(directory,name),value)
const progress = step => console.log('Checking',step)
const server=await startLanguageFixture()
const cleanup=[]
const report={mode:values.both?'both':values.web?'web':'android', completed:[]}

async function choose(page, tag) {
  await page.locator('.language-setting .language-trigger').click()
  await page.locator('[role=option][lang="'+tag+'"]').click()
  await page.waitForFunction(expected=>document.documentElement.lang===expected,tag,{timeout:30000})
}

async function openBrowser(id) {
  const modulePath=process.env.OMOWRIGHT_MODULE
  const engine=await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'omowright')
  const profile=await mkdtemp(join(tmpdir(),'ledger-language-'))
  cleanup.push(()=>rm(profile,{recursive:true,force:true,maxRetries:4}))
  const browser=await engine.connectPipe({
    browserPath:engine.detectBrowsers().find(b=>b.installed).binary,
    browserArgs:['--headless','--no-first-run','--disable-gpu','--renderer-process-limit=1','--window-size=1280,900','--user-data-dir='+profile],
    storageRoot:profile,
  })
  cleanup.push(()=>browser.close())
  const page=await browser.newTab(server.url+'/__qa/sign-in?ticket='+server.cookies.get(id))
  await page.waitForFunction(()=>document.querySelectorAll('.nav-item').length>0,undefined,{timeout:30000})
  await page.locator('.nav-item').last().click()
  await page.waitForFunction(()=>document.querySelector('.language-setting .language-trigger')!==null,undefined,{timeout:15000})
  return page
}

async function native(id,edit) {
  const response=await fetch(server.url+'/api/mobile/v1/account/language',{
    method:edit?'PATCH':'GET',
    headers:{authorization:'Bearer '+server.tokens.get(id),'X-Ledger-Protocol':'2','Content-Type':'application/json'},
    body:JSON.stringify(edit),
  })
  assert.equal(response.status,200)
  return response.json()
}

async function exportDigest() {
  const response = await fetch(server.url+'/api/mobile/v1/exports/transactions?selection=current_filter&currency=CAD',{
    headers:{authorization:'Bearer '+server.tokens.get('owner'),'X-Ledger-Protocol':'2'},
  })
  assert.equal(response.status,200)
  assert.match(response.headers.get('content-type') ?? '',/^text\/csv/)
  assert(Number(response.headers.get('x-worker-exported-rows'))>0,'Export fixture needs a transaction')
  return createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex')
}

async function verifyWeb() {
  progress('browser settings')
  const page=await openBrowser('owner')
  const other=await openBrowser('second')
  await other.waitForFunction(()=>document.documentElement.lang==='fr',undefined,{timeout:15000})
  const checkSecond=async()=>{
    assert.equal(await other.evaluate(()=>document.documentElement.lang),'fr')
    assert.deepEqual(await native('second'),{language:'fr',revision:1})
  }
  const before=await server.financialDigest()
  for(const [i,tag] of ['zh-Hans','zh-Hant','fr','ja','es','en'].entries()) {
    await choose(page,tag)
    await page.waitForFunction(()=>!document.querySelector('.language-sync'),undefined,{timeout:15000})
    assert.deepEqual(await native('owner'),{language:tag,revision:i+2})
    await checkSecond()
    await save('settings-'+tag+'.png',await page.screenshot())
    report.completed.push('web '+tag)
  }
  await native('owner',{language:'ja',expectedRevision:7})
  const committed=Date.now()
  await page.waitForFunction(()=>document.documentElement.lang==='ja',undefined,{timeout:30000})
  report.nativeApiToWebMs=Date.now()-committed
  assert(report.nativeApiToWebMs<=30000)
  await checkSecond()
  assert.deepEqual(await server.financialDigest(),before)
  report.completed.push('second account and financial digests unchanged')
  return {page,checkSecond}
}

function successfulLanguageRead(event) {
  if (event.path !== '/api/account/language') return false
  return event.status === 200 && event.method === 'GET'
}

async function verifyRecovery({page,checkSecond}) {
  const before = await server.financialDigest()
  const original = await native('owner')
  const failedChoice = async tag => {
    server.disconnectWebWrites(true)
    await choose(page,tag)
    await page.waitForFunction(()=>document.querySelectorAll('.language-sync button').length===1,undefined,{timeout:10000})
  }
  progress('conflicting account edit')
  await failedChoice('zh-Hant')
  assert.deepEqual(await native('owner'),original)
  const remote = await native('owner',{language:'en',expectedRevision:original.revision})
  server.disconnectWebWrites(false)
  await page.locator('.language-sync button').click()
  await page.waitForFunction(()=>document.querySelectorAll('.language-sync button').length===2,undefined,{timeout:10000})
  await save('conflict.png',await page.screenshot())
  await page.locator('.language-sync button').first().click()
  await page.waitForFunction(()=>document.documentElement.lang==='en' && !document.querySelector('.language-sync'),undefined,{timeout:10000})
  assert.deepEqual(await native('owner'),remote)
  report.completed.push('failed write and divergent account choice')
  progress('pending write across sign-in')
  await failedChoice('zh-Hans')
  await page.goto(server.url+'/__qa/sign-in?ticket='+server.cookies.get('second'))
  await page.waitForFunction(()=>document.documentElement.lang==='fr',undefined,{timeout:15000})
  server.disconnectWebWrites(false)
  progress('second account refresh')
  const priorReads=server.events.length
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await page.waitForFunction(()=>document.querySelectorAll('.nav-item').length>0)
  await page.locator('.nav-item').last().click()
  await page.waitForFunction(()=>document.querySelector('.language-setting .language-trigger [lang=fr]')!==null)
  const deadline = Date.now()+10000
  while (!server.events.slice(priorReads).some(successfulLanguageRead)) {
    assert(Date.now()<deadline,'No successful refresh for the second account')
    await delay(100)
  }
  assert.deepEqual(await native('owner'),remote)
  await checkSecond()
  assert.deepEqual(await server.financialDigest(),before)
  report.completed.push('same browser switched accounts while a write was pending')
}

async function verifyAndroid(web) {
  progress('Android instrumentation')
  const serial = process.env.ANDROID_SERIAL
  assert(/^emulator-\d+$/.test(serial), 'Set ANDROID_SERIAL to the disposable emulator')
  const pkg = 'com.lofuyu.borderledger.languageqa'
  const adb = (...args) => promisify(execFile)(process.env.ADB || 'adb', ['-s',serial,...args],
    {encoding:'buffer',maxBuffer:12*1024*1024,timeout:args.includes('instrument')?240000:30000})
    .then(result=>result.stdout,error=>{
      const method = args.includes('instrument') ? 'instrument' : args.slice(0,2).join(' ')
      throw new Error('Emulator command failed: '+method+' ('+(error.code ?? error.signal)+')')
    })
  const shell = async (...args) => (await adb('shell',...args)).toString().trim()
  assert.match(await shell('pm','path',pkg),/^package:/)
  const port = 'tcp:'+new URL(server.url).port
  const reverse = (await adb('reverse','--list')).toString()
  if (!reverse.split('\n').some(line=>line.trim().endsWith(' '+port+' '+port))) {
    await adb('reverse','--no-rebind',port,port)
    cleanup.push(()=>adb('reverse','--remove',port))
  }
  const before = await server.financialDigest()
  const test = web?'interactive':'roundTripAndConflict'
  if (web) {
    await native('owner',{language:'en',expectedRevision:8})
    await web.page.waitForFunction(()=>document.documentElement.lang==='en',undefined,{timeout:30000})
  }
  const run = shell('am','instrument','-w','-e','qaRun',server.secret,'-e','qaPort',new URL(server.url).port,
    '-e','qaInteractive',web?'1':'0','-e','class','com.lofuyu.borderledger.ui.settings.AccountLanguageWorkerTest#'+test,
    pkg+'.test/androidx.test.runner.AndroidJUnitRunner').catch(()=> '')
  const verifyRun = async () => {
    const result = await run
    if (!result.includes('OK (1 test)')) {
      const reason = result.split('\n').find(line=>/Exception|AssertionError|IllegalState|INSTRUMENTATION_FAILED/.test(line))
      console.error('Instrumentation failure',reason?.split(':')[0].slice(0,120))
    }
    assert(/OK \(1 test\)/.test(result) && !/FAILURES|INSTRUMENTATION_FAILED|ignored/i.test(result),
      'Instrumentation did not complete successfully')
  }
  if (!web) {
    await verifyRun()
    assert.deepEqual(await native('owner'),{language:'ja',revision:2})
    report.completed.push('Android round trip and revision conflict')
  } else {
    const {page,checkSecond} = web
    const find = async (label,name) => {
      const deadline = Date.now()+30000
      do {
        const xml = (await adb('exec-out','uiautomator','dump','/dev/tty')).toString()
        const node = xml.match(/<node\b[^>]+>/g)?.find(n=>n.includes('content-desc="'+label+'"'))
        if (xml.includes('</hierarchy>')) await save(name+'.xml',xml.slice(0,xml.lastIndexOf('</hierarchy>')+12))
        if (node) {
          await save(name+'.png',await adb('exec-out','screencap','-p'))
          return node
        }
        await delay(300)
      } while(Date.now()<deadline)
      throw new Error('Missing Android accessibility label '+label)
    }
    const tap = async node => {
      const [,x,y,right,bottom] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number)
      assert(right>x && bottom>y)
      await shell('input','tap',String(Math.floor((x+right)/2)),String(Math.floor((y+bottom)/2)))
    }
    try {
      const ready = Date.now()+60000
      // Android creates the app cache lazily on the first launch after installation.
      while (true) {
        const files = await shell('run-as',pkg,'ls','cache').catch(() => '')
        if (files.split(/\s+/).includes('qa-language-ready')) break
        assert(Date.now()<ready,'Android fixture did not start')
        await delay(400)
      }
      await tap(await find('Language: English','android-en'))
      const option = await find('日本語','android-options')
      const started = Date.now()
      await tap(option)
      await page.waitForFunction(()=>document.documentElement.lang==='ja',undefined,{timeout:30000})
      report.androidToWebMs=Date.now()-started
      assert(report.androidToWebMs<=30000)
      await find('言語：日本語','android-ja')
      assert.deepEqual(await native('owner'),{language:'ja',revision:10})
      await checkSecond()
      const selected=Date.now()
      await choose(page,'es')
      await find('Idioma: Español','android-es')
      report.webToAndroidMs=Date.now()-selected
      assert(report.webToAndroidMs<=30000)
      assert.deepEqual(await native('owner'),{language:'es',revision:11})
      await checkSecond()
      report.completed.push('two foreground clients')
    } finally {
      await shell('run-as',pkg,'touch','cache/qa-language-stop').catch(async () => {
        await delay(500)
        await shell('run-as',pkg,'touch','cache/qa-language-stop')
      })
      await verifyRun()
    }
  }
  assert.deepEqual(await native('second'),{language:'fr',revision:1})
  assert.deepEqual(await server.financialDigest(),before)
}

// A crashed browser can leave its pipe open indefinitely under memory pressure.
const timeout = setTimeout(() => {
  console.error('Integration check timed out before cleanup completed')
  process.exit(1)
}, 300000)
try {
  await native('owner',{language:'en',expectedRevision:0})
  await native('second',{language:'fr',expectedRevision:0})
  const csvBefore = await exportDigest()
  const web = values.web || values.both ? await verifyWeb() : null
  if(values.android || values.both) await verifyAndroid(web)
  if(web) await verifyRecovery(web)
  assert.equal(await exportDigest(), csvBefore)
  report.completed.push('CAD transaction CSV bytes unchanged')
  await save(report.mode+'.json',JSON.stringify(report,null,2))
  console.log(report)
} finally {
  try { for(const dispose of cleanup.reverse()) await dispose() }
  finally { await server.close(); clearTimeout(timeout) }
}
