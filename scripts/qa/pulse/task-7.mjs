import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';

const proof = process.env.PULSE_VISUAL_CAPTURE ?? '.omo/evidence/pulse-phase-6/run1/task-7-pulse-phase-6';
const save = (output, name, data) => writeFileSync(join(output, name), JSON.stringify(data, null, 2));
const refund = '+90,071,992,547,409.91 CAD';

// Render the production roles in the same built document as the signed-in shell.
function specimen({fallback, refund}) {
  const root = document.documentElement;
  if (fallback) root.style.fontSize = '200%';
  const panel = document.createElement('main');
  panel.style.cssText = 'margin:auto;max-width:640px;padding:var(--space-inset);display:grid;gap:var(--space-related);grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere';
  const add = (role, text, tag = 'div') => {
    const el = document.createElement(tag);
    el.className = 'pulse-' + role;
    el.textContent = text;
    panel.append(el);
    return el;
  };
  const brand = add('amount', 'Border Ledger');
  brand.style.cssText = 'display:flex;gap:12px;text-align:start';
  brand.prepend(document.querySelector('.brand-mark').cloneNode(true));
  add('support', 'Spending · Dec 8–14');
  const hero = add('hero', '846.20 ');
  const unit = document.createElement('span');
  unit.className = 'pulse-unit';
  unit.textContent = 'CAD';
  hero.append(unit);
  add('page', 'Latest payments');
  add('section', 'Sephora');
  add('amount', '−30.00 CAD');
  const mixed = add('body', '');
  for (const name of ['退款', ' Refund ', '归还']) {
    const span = document.createElement('span');
    span.textContent = name;
    const marker = document.createElement('i');
    marker.style.display = 'inline-block';
    span.append(marker);
    mixed.append(span);
  }
  const large = add('amount', '');
  for (const group of refund.split(/(?<=,)/)) large.append(group, document.createElement('wbr'));
  add('support', 'Vérifier les remboursements internationaux');
  const button = add('body', '查看所有跨境交易退款详情', 'button');
  button.classList.add('primary-button');
  document.getElementById('root').hidden = true;
  document.body.append(panel);
  button.focus();
}

async function measurements() {
  await document.fonts.ready;
  const panel = document.querySelector('body > main');
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
  const colors = {};
  panel.append(probe);
  for (const name of ['ink','muted','accent','onAccent','attention','danger','comparison','boundary','surface','canvas','selection','rule']) {
    probe.style.color = 'var(--' + name + ')';
    colors[name] = getComputedStyle(probe).color.match(/\d+/g).map(Number);
  }
  const fieldBorders = [];
  for (const group of ['manual-form', 'transaction-detail-form', 'category-manager', 'category-picker draft-category']) {
    const field = document.createElement('input');
    probe.className = group;
    probe.append(field);
    fieldBorders.push(getComputedStyle(field).borderTopColor);
    field.remove();
  }
  const type = {};
  for (const name of ['hero','page','section','body','amount','support']) {
    probe.className = 'pulse-' + name;
    const style = getComputedStyle(probe);
    const digits = Array.from('0123456789', digit => {
      probe.textContent = digit.repeat(10);
      return probe.getBoundingClientRect().width / 10;
    });
    type[name] = {size: style.fontSize, weight: style.fontWeight, line: style.lineHeight, digits};
  }
  probe.remove();
  const button = panel.querySelector('button');
  const unit = panel.querySelector('.pulse-unit');
  const baseline = el => {
    const marker = document.createElement('i');
    marker.style.display = 'inline-block';
    el.prepend(marker);
    const top = marker.getBoundingClientRect().top;
    marker.remove();
    return top;
  };
  const unitStyle = getComputedStyle(unit);
  const iso = {size: parseFloat(unitStyle.fontSize), color: unitStyle.color, baseline: baseline(unit)};
  iso.heroBaseline = baseline(unit.parentElement);
  const box = button.getBoundingClientRect();
  return {
    colors, type, iso, fieldBorders, widthCss: innerWidth, firstFrame: window.pulseFrame, canvas: getComputedStyle(document.body).backgroundColor,
    baselines: Array.from(panel.querySelectorAll('i'), marker => marker.getBoundingClientRect().top),
    manrope: Array.from(document.fonts).find(font => font.family === 'Manrope')?.status,
    text: panel.innerText, width: box.width, height: box.height, label: button.innerText,
    focus: getComputedStyle(button).outlineStyle,
    clipped: Array.from(panel.children).filter(el => el.scrollWidth > el.clientWidth + 1 || (getComputedStyle(el).overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1)).map(el => el.innerText),
  };
}

function luminance(rgb) {
  const [r,g,b] = rgb.map(c => c / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126*r + .7152*g + .0722*b;
}

function verify(check, data, fallback, theme) {
  const {colors, type, baselines, text} = data;
  const contrast = (a,b) => (Math.max(luminance(a),luminance(b)) + .05) / (Math.min(luminance(a),luminance(b)) + .05);
  check('first frame follows theme', data.firstFrame, theme === 'dark' ? 'rgb(9, 20, 21)' : 'rgb(244, 251, 249)');
  check('canvas preserved after hydration', data.canvas, data.firstFrame);
  check('actual variable asset state', data.manrope, fallback ? 'error' : 'loaded');
  check('six role weights', Object.values(type).map(t => Number(t.weight)), [670,720,700,500,650,500]);
  check('tabular amounts and hero', Object.values(type).every(t => Math.max(...t.digits) - Math.min(...t.digits) < .05), true);
  check('smaller ISO', data.iso.size < parseFloat(type.hero.size), true);
  check('muted ISO', data.iso.color, 'rgb(' + colors.muted.join(', ') + ')');
  if (fallback && data.widthCss === 320) {
    check('ISO wraps below enlarged amount', data.iso.baseline > data.iso.heroBaseline, true);
  } else {
    check('ISO shares amount baseline', data.iso.baseline, data.iso.heroBaseline);
  }
  check('three mixed script runs', baselines.length, 3);
  check('aligned mixed scripts', new Set(baselines).size, 1);
  check('signed refund intact', text.includes(refund), true);
  check('signed debit intact', text.includes('−30.00 CAD'), true);
  check('no clipped label or glyph box', data.clipped, []);
  check('named control', data.label, '查看所有跨境交易退款详情');
  check('visible focus', data.focus, 'solid');
  check('48px control', Math.min(data.width,data.height) >= 48, true);
  check('text contrast', ['ink','muted','accent','attention','danger'].every(k => contrast(colors[k],colors.canvas) >= 4.5), true);
  check('input boundaries', data.fieldBorders, Array(4).fill('rgb(' + colors.boundary.join(', ') + ')'));
  check('action text contrast', contrast(colors.onAccent,colors.accent) >= 4.5, true);
  check('comparison and boundary contrast', ['comparison','boundary'].every(k => contrast(colors[k],colors.canvas) >= 3), true);
}

async function chooseAppearance(page, preference) {
  await page.locator('button[aria-controls="profile-panel"]').click();
  await page.getByRole('combobox', {name:'Appearance'}).selectOption(preference);
  await page.reload();
  await page.waitForSelector('.brand-mark', {state:'attached'});
  await page.waitForFunction(() => window.pulseFrame);
  return page.evaluate(() => {
    const bar = [...document.querySelectorAll('meta[name="theme-color"]')].find(meta => matchMedia(meta.media).matches);
    return {theme: document.documentElement.dataset.theme, bar: bar.content};
  });
}

async function renderRoleSheet(page, context, example) {
  const {output, check} = context;
  const {width, theme, fallback} = example;
  const name = theme + '-' + width;
  const opposite = theme === 'dark' ? 'light' : 'dark';
  const preference = fallback ? theme : 'system';
  await page.emulateMedia({colorScheme: fallback ? opposite : theme});
  const appearance = await chooseAppearance(page, preference);
  check('saved appearance and browser bar', appearance, {theme: preference, bar: theme === 'light' ? '#F4FBF9' : '#091415'});
  await page.screenshot({path: join(output, name + '-app.png')});
  await page.evaluate(specimen, {fallback, refund});
  const data = await page.evaluate(measurements);
  save(output, name + '.json', {appearance, ...data});
  await page.screenshot({path: join(output, name + '.png'), fullPage: true});
  verify(check, data, fallback, theme);
  await page.reload();
}

async function web(context, fallback) {
  const {output} = context;
  await withWebApp(context, async page => {
    if (fallback) await page.route('**/*Manrope*.woff2', route => route.abort());
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.body) return;
        window.pulseFrame = getComputedStyle(document.documentElement).backgroundColor;
        observer.disconnect();
      });
      observer.observe(document, {childList:true, subtree:true});
    });
    for (const width of [1440, 320]) {
      await page.setViewportSize({width, height: 840});
      for (const theme of ['light','dark']) {
        await renderRoleSheet(page, context, {width, theme, fallback});
      }
    }
  });
  const remainingProfiles = readdirSync(context.profile);
  save(output, 'cleanup.json', {remainingProfiles, injectedFailure: fallback});
  context.check('isolated browser profile removed', remainingProfiles, []);
}

function verifyNativeInputs(check, capture) {
  const sources = JSON.parse(readFileSync(join(proof, 'native-source-hashes.json')));
  const binaries = JSON.parse(readFileSync(join(proof, 'native-bundle-hashes.json')));
  const hash = (list, file) => list.find(row => row.Path.replaceAll('\\', '/').endsWith('/' + file))?.Hash.toLowerCase();
  check('APK matches device proof', capture.buildSha256.toLowerCase(), hash(binaries, 'emulator.apk'));
  check('Metro matches device proof', capture.bundleSha256.toLowerCase(), hash(binaries, 'index.android.bundle'));
  const inputs = [
    'shared/ui/pulse.ts', 'mobile/global.css', 'mobile/metro.config.js', 'mobile/qa/PulseSpecimen.jsx',
    'mobile/qa/pulse-specimen.mjs', 'mobile/src/features/auth/presentationPolicy.ts',
    ...['palette.ts', 'typography.ts', 'text.tsx', 'PulseMark.tsx'].map(name => 'mobile/src/components/ui/' + name),
  ];
  for (const file of inputs) {
    check('rendered native source matches checkout', createHash('sha256').update(readFileSync(file)).digest('hex'), hash(sources, file));
  }
}

function native(check, fallback) {
  const path = join(proof, 'native.json');
  check('native receipt available', existsSync(path), true);
  const capture = JSON.parse(readFileSync(path));
  check('isolated native host', capture.host, 'android-probe');
  check('probe package', capture.packageName, 'com.lofuyu.borderledger.probe');
  check('native build and bundle identified', [capture.buildSha256, capture.bundleSha256].every(value => /^[a-f0-9]{64}$/i.test(value)), true);
  verifyNativeInputs(check, capture);
  check('emulator only', /^emulator-\d+$/.test(capture.serial), true);
  const cases = capture.cases.filter(c => c.fallback === fallback);
  const suffix = fallback ? '-fallback' : '';
  check('native theme pair', cases.map(c => c.id).sort(), ['dark' + suffix, 'light' + suffix]);
  for (const entry of cases) {
    const observed = JSON.parse(readFileSync(join(proof, 'native', entry.id + '.json')));
    check('on-device specimen bundle', observed.loadedBundleSha256, capture.bundleSha256);
    check('indexed specimen bundle', entry.loadedBundleSha256, observed.loadedBundleSha256);
    check('native role measurements', ['digits','refund','mixed','targets','labels','theme'].every(k => entry.checks[k] === true), true);
    check('rendered digit advance', entry.digitAdvance > 0, true);
    check('exact native refund', entry.measurements.find(row => row.id === 'refund')?.text, refund);
    check('native font scaling', entry.fontScale > 1, fallback);
    for (const ext of ['png','xml','json']) {
      const file = 'native/' + entry.id + '.' + ext;
      check('native artifact listed', entry.artifacts.includes(file), true);
      check('native artifact captured', readFileSync(join(proof, file)).length > 0, true);
    }
  }
}

async function run(context, fallback) {
  const {check} = context;
  await web(context, fallback);
  const fonts = JSON.parse(readFileSync(join(proof, 'fonts.json')));
  check('licensed actual instances', fonts.actual.map(f => f.weight).sort(), [500,500,650,650,670,670,700,700,720,720]);
  check('measured font advances', fonts.actual.every(f => f.tabular.length === 10 && new Set(f.tabular).size === 1), true);
  check('packaged fonts and notices', fonts.artifacts.map(f => f.path).sort(), [
    'src/assets/Manrope.woff2', 'public/fonts/Manrope-OFL.txt', 'mobile/assets/fonts/Manrope-OFL.txt',
    ...[500,650,670,700,720].map(weight => 'mobile/assets/fonts/Manrope-' + weight + '.ttf'),
  ].sort());
  check('font bytes match measured instances', fonts.artifacts.every(f =>
    createHash('sha256').update(readFileSync(f.path)).digest('hex') === f.sha256), true);
  native(check, fallback);
}

export const happy = context => run(context, false);
export const failure = context => run(context, true);
