import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { assertNativeResult, steps } from '../../../mobile/qa/pulse-native.mjs';
import { parseFrames } from '../../../mobile/qa/pulse-frames.mjs';

const { DOMParser } = new JSDOM().window;
const xmlParser = new DOMParser();
const validDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export const pixelPackage = 'com.lofuyu.borderledger.pulsepixelqa';
export const pixelActivity = pixelPackage + '/com.lofuyu.borderledger.react.ReactNativeActivity';

export function identifyPixel({ serial, packageName, apkSha256 }, inventory) {
  assert(packageName === pixelPackage, 'Unapproved physical QA package');
  assert(validDigest(apkSha256), 'Missing signed APK digest');
  assert(typeof serial === 'string' && /^[A-Za-z0-9]{8,32}$/.test(serial), 'Invalid Pixel serial');
  const rows = inventory.trim().split(/\r?\n/).filter(line => line.split(/\s+/)[0] === serial);
  assert(rows.length === 1, 'Missing or ambiguous Pixel');
  const online = /^\S+\s+device product:blazer model:Pixel_10_Pro device:blazer transport_id:([1-9]\d*)$/;
  const match = online.exec(rows[0]);
  assert(match, 'Unrecognized or offline Pixel');
  return match[1];
}

export function requireScope(expected, current) {
  assert(validDigest(expected.apkSha256), 'Missing APK scope');
  assert(typeof expected.transport === 'string' && /^[1-9]\d*$/.test(expected.transport), 'Missing transport scope');
  const sameBuild = current.transport === expected.transport && current.apkSha256 === expected.apkSha256;
  const available = current.profile === '0' && current.unlocked === true && current.foreground === true;
  assert(sameBuild && available, 'Lost foreground, user, device or signed package scope');
}

export function guardedTree(expected, readScope, readTree) {
  requireScope(expected, readScope());
  const xml = readTree();
  requireScope(expected, readScope());
  const root = xmlParser.parseFromString(xml, 'application/xml').documentElement;
  assert(root.tagName === 'hierarchy' && root.childElementCount, 'Unscoped or missing hierarchy');
  for (const node of root.querySelectorAll('*')) {
    assert(node.tagName === 'node' && node.getAttribute('package') === pixelPackage, 'Foreign hierarchy');
  }
  return xml;
}

function tappable(node, pattern) {
  if (node.getAttribute('package') !== pixelPackage) return false;
  return ['content-desc', 'text'].some(name => pattern.test(node.getAttribute(name) ?? ''));
}

export function buttonTap(xml, pattern, width, height) {
  const doc = xmlParser.parseFromString(xml, 'application/xml');
  const buttons = doc.querySelectorAll('node[enabled="true"][clickable="true"]:not([visible-to-user="false"])');
  for (const node of buttons) {
    if (!tappable(node, pattern)) continue;
    const [l,t,r,b] = (node.getAttribute('bounds')?.match(/-?\d+/g) ?? []).map(Number);
    const x = Math.round((l + r) / 2), y = Math.round((t + b) / 2);
    const safe = (position, size) => position > size * .03 && position < size * .97;
    if (safe(x, width) && safe(y, height)) return 'tap ' + x + ' ' + y;
  }
}

export function queryInput(state, text) {
  assert(text === 'R' || text === 'ent', 'Unexpected query');
  const previous = steps.find(step => step.query === (text === 'R' ? '' : 'R'));
  assertNativeResult({ ...state, ...previous, packageName: pixelPackage });
  return 'text ' + text;
}

// A display timestamp alone says nothing about which result the frame contained.
export function presentedFrames(log, afterNs) {
  return parseFrames(log, pixelPackage)
    .filter(row => row.window === pixelActivity && row.presentedNs > afterNs && /^[1-9]\d*$/.test(row.frameId))
    .map(({ frameId, presentedNs }) => ({ frameId, presentedNs }));
}
