import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { buttonTap, guardedTree, queryInput, identifyPixel, pixelActivity, pixelPackage, requireScope } from './pixel.mjs';

function adb(...args) {
  const result = spawnSync('adb', args, { windowsHide: true, encoding: 'utf8', timeout: 20_000, maxBuffer: 3_000_000 });
  assert(result.status === 0, 'Scoped Pixel command failed');
  return result.stdout.trim();
}

const foreground = "dumpsys window | grep -F 'mCurrentFocus=Window{' | grep -Fq ' u0 " + pixelActivity + "}'";
const unlocked = "dumpsys window policy | grep -q '^ *inputRestricted=false$' && dumpsys power | grep -q '^  mWakefulness=Awake$'";
const active = 'test "$(am get-current-user)" = 0 && ' + unlocked + ' && ' + foreground;

// Keep foreign window data on the device, even if focus moves during a read.
const dump = [
  active + ' || exit 1',
  'xml=$(uiautomator dump /proc/self/fd/1 2>/dev/null) || exit 1',
  active + ' || exit 1',
  'printf "%s" "$xml" | sed \'s/ package="' + pixelPackage.replaceAll('.', '\\.') + '"//g\' | grep -q " package=" && exit 1',
  'printf "%s" "$xml" | sed "s@</hierarchy>UI hierchary dumped to: /proc/self/fd/1@</hierarchy>@; /UI hierchary dumped to: /{ /<hierarchy/!d; }"',
].join('\n');

function verifiedPath(path) {
  const match = /^package:(\/data\/app\/[~\w=-]+\/com\.lofuyu\.borderledger\.pulsepixelqa-[\w=-]+\/base\.apk)$/.exec(path);
  assert(match, 'Missing or ambiguous signed Pixel package');
  return match[1];
}

// Installation and removal are external. Only attach after verifying the signed local APK.
export function pixelDevice(selection) {
  const target = { ...selection };
  const identify = () => identifyPixel(target, adb('devices', '-l'));
  const expected = { transport: identify(), apkSha256: target.apkSha256 };
  const shell = command => adb('-t', expected.transport, 'shell', command);
  const readScope = () => {
    const transport = identify();
    assert(transport === expected.transport, 'Pixel transport changed');
    const endpoints = adb('-t', transport, 'reverse', '--list').split(/\r?\n/).filter(line => line.includes(' tcp:8081 '));
    assert(endpoints.length === 1 && endpoints[0].endsWith(' tcp:8081 ' + target.endpoint), 'Lost QA tunnel');
    const path = verifiedPath(shell('pm path --user 0 ' + pixelPackage));
    const apkSha256 = shell('sha256sum ' + path).split(/\s+/)[0];
    const [profile, awake, focus] = shell('am get-current-user; ' + unlocked +
      ' && echo awake || echo locked; ' + foreground + ' && echo focused || echo away').split(/\r?\n/);
    return { transport, apkSha256, profile, unlocked: awake === 'awake', foreground: focus === 'focused' };
  };
  const check = () => requireScope(expected, readScope());
  const perform = command => {
    check();
    return shell(active + ' || exit 1\n' + command);
  };
  const tree = () => guardedTree(expected, readScope, () => shell(dump));
  check();
  const [width, height] = shell('wm size').match(/(\d+)x(\d+)$/).slice(1).map(Number);
  const ime = () => perform("dumpsys input_method | grep -q 'mInputShown=true' && echo yes || echo no") === 'yes';
  const input = action => perform('input ' + action);
  return {
    tree, check, width, height, ime,
    frames: () => perform('dumpsys gfxinfo ' + pixelPackage + ' framestats'),
    resetFrames: () => perform('dumpsys gfxinfo ' + pixelPackage + ' reset >/dev/null'),
    events: () => perform('pid=$(pidof -s ' + pixelPackage + ') || exit 1\n' +
      "logcat -d --pid=$pid -v raw ReactNativeJS:I '*:S' | grep -E '^PX_(REQUEST|RESULT|CANCEL) ' || true"),
    tap(pattern) {
      const command = buttonTap(tree(), pattern, width, height);
      if (!command) return false;
      input(command);
      return true;
    },
    swipe(down) {
      const x = Math.round(width / 2), y = Math.round(height * .32), end = Math.round(height * .73);
      input(['swipe', x, down ? y : end, x, down ? end : y, 350].join(' '));
    },
    type(text) {
      input(queryInput({ tree: tree(), ime: ime(), width, height }, text));
    },
    hideAmountIme() {
      if (!ime()) return;
      const fields = tree().match(/<node\b[^>]*>/g);
      const focused = fields.find(node => node.includes('focused="true"') && node.includes('class="android.widget.EditText"'));
      assert(focused?.includes('content-desc="Amount"'), 'Cannot dismiss unrelated keyboard');
      input('keyevent KEYCODE_BACK');
    },
  };
}
