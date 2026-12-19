import { describe, expect, it } from 'vitest';

const moduleUrl = new URL('../scripts/qa/pulse/pixel.mjs', import.meta.url);
const { identifyPixel, guardedTree, presentedFrames, buttonTap, queryInput } = await import(moduleUrl.href);

const serial = 'QA0123456789';
const packageName = 'com.lofuyu.borderledger.pulsepixelqa';
const inventory = serial + '    device product:blazer model:Pixel_10_Pro device:blazer transport_id:4';
const apkSha256 = 'b'.repeat(64);
const target = { serial, packageName, apkSha256 };
const tree = '<hierarchy><node package="' + packageName + '" text="Timing ledger 50" /></hierarchy>';
const scope = { transport: '4', apkSha256, foreground: true, unlocked: true, profile: '0' };

describe('isolated physical Pulse capture', () => {
  it('selects only the explicit online Pixel even alongside the emulator', () => {
    expect(identifyPixel(target, 'emulator-5554 device\n' + inventory)).toBe('4');
  });

  it.each([
    '', inventory.replace('device product', 'offline product'), inventory.replace('blazer', 'unknown'),
    inventory.replace(serial, 'QA9876543210'), inventory + '\n' + inventory, inventory.replace(serial, 'emulator-5554'),
  ])('rejects unknown, ambiguous or offline hardware %s', devices => {
    expect(() => identifyPixel(target, devices)).toThrow(/Pixel/);
  });

  it.each(['com.lofuyu.borderledger', 'com.lofuyu.borderledger.probe', packageName + '.other'])(
    'refuses %s before reading a screen', name => {
      expect(() => identifyPixel({ ...target, packageName: name }, inventory)).toThrow(/package/);
    });

  it.each([
    { transport: '5' }, { profile: '10' }, { unlocked: false }, { apkSha256: 'c'.repeat(64) },
    { foreground: false },
  ])('discards a capture if scope changes during observation %j', change => {
    let active = scope;
    const capture = () => guardedTree(scope, () => active, () => {
      active = { ...scope, ...change };
      return tree;
    });
    expect(capture).toThrow(/scope/);
  });

  it('rejects accidentally omitted or malformed identity pins even if the readings agree', () => {
    for (const pins of [{ transport: '' }, { apkSha256: 'short' }, { transport: undefined, apkSha256: undefined }]) {
      const state = { ...scope, ...pins };
      expect(() => guardedTree(state, () => state, () => tree)).toThrow(/scope/);
    }
  });

  it('checks scope before a read and admits only complete single-package trees', () => {
    const lost = () => ({ ...scope, foreground: false });
    expect(() => guardedTree(scope, lost, () => { throw Error('unscoped read'); })).toThrow(/scope/);
    for (const xml of ['', '<hierarchy/>', tree + tree, tree.replace('text=', 'package="other" text='),
      tree.replace('/>', '>'), tree.replace('</hierarchy>', ''),
      tree.replace('</hierarchy>', '<node package="unrelated.app"/></hierarchy>')]) {
      expect(() => guardedTree(scope, () => scope, () => xml)).toThrow(/hierarchy/);
    }
    expect(guardedTree(scope, () => scope, () => tree)).toBe(tree);
  });

  it('only presses a visible, enabled app control outside system bars', () => {
    const button = tree.replace('text="Timing ledger 50"', 'clickable="true" enabled="true" content-desc="Activity" bounds="[50,120][150,240]"');
    expect(buttonTap(button, /^Activity$/, 1080, 2410)).toBe('tap 100 180');
    for (const xml of [tree, button.replace('Activity', 'Unknown'), button.replace('enabled="true"', 'enabled="false"'),
      button.replace('[50,120][150,240]', '[50,1][150,21]'), button.replace('[50,120][150,240]', '[50,2341][150,2400]')]) {
      expect(buttonTap(xml, /^Activity$/, 1080, 2410)).toBeUndefined();
    }
  });

  it('refuses typing over a stale picker, hidden IME or unrelated input field', () => {
    const field = '<node package="' + packageName + '" class="android.widget.EditText" text="" focused="true" enabled="true" ' +
      'bounds="[50,110][640,202]" content-desc="Search or add a category"/>';
    const choice = '<node package="' + packageName + '" class="android.widget.RadioButton" clickable="true" enabled="true" ' +
      'bounds="[50,250][640,350]" content-desc="Food"/>';
    const state = { ime: true, width: 1080, height: 2410, tree: field + choice };
    expect(queryInput(state, 'R')).toBe('text R');
    expect(() => queryInput({ ...state, ime: false }, 'R')).toThrow(/focus/);
    expect(() => queryInput({ ...state, tree: field }, 'R')).toThrow(/row/);
    expect(() => queryInput({ ...state, tree: state.tree.replace('focused="true"', 'focused="false"') }, 'R')).toThrow(/focus/);
    expect(() => queryInput(state, 'ent')).toThrow(/search/);
    expect(() => queryInput(state, 'R;exit')).toThrow(/query/);
  });

  it('keeps only completed display timestamps from the scoped window after the previous frame', () => {
    const header = 'Flags,FrameTimelineVsyncId,IntendedVsync,FrameCompleted,DisplayPresentTime,';
    const frames = (name: string, lines: string[]) =>
      ['Window: ' + name + '/com.lofuyu.borderledger.react.ReactNativeActivity', '---PROFILEDATA---',
        header, ...lines, '---PROFILEDATA---'].join('\n');
    const log = frames(packageName + '.other', ['0,5,100,110,115,']) + '\n' + frames(packageName, [
      ',4,100,120,125,', '0,6,100,110,115,', '0,7,120,130,0,', '1,8,155,167,170,', '0,9,170,180,9223372036854775807,',
      '0,10,182,190,189,', '0,11,192,202,210,',
    ]);
    expect(presentedFrames(log, 115)).toEqual([{ frameId: '11', presentedNs: 210 }]);
  });
});
