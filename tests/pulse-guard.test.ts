import { describe, expect, it } from 'vitest';

const guard = new URL('../scripts/qa/pulse/guard.mjs', import.meta.url);
const { validateTarget } = await import(guard.href);
const target = {
  serial: 'emulator-5554',
  devices: ['emulator-5556', 'emulator-5554'],
  packageName: 'com.lofuyu.borderledger.probeprofile',
  origin: 'http://127.0.0.1:48761',
};

describe('Pulse QA target preflight', () => {
  it.each([
    ['com.lofuyu.borderledger.probe', 1024],
    ['com.lofuyu.borderledger.probeprofile', 48761],
    ['com.lofuyu.borderledger.languageqa', 65535],
  ])('accepts an explicit emulator and %s on loopback port %i', (packageName, port) => {
    expect(() => validateTarget({ ...target, packageName, origin: 'http://127.0.0.1:' + port })).not.toThrow();
  });

  it.each(['', 'SYNTHETIC_PHONE', 'emulator-0', 'emulator-65536', 'emulator-5554\n', 'emulator-5554 -d'])
    ('refuses non-emulator or malformed serial %j even when listed', serial => {
      expect(() => validateTarget({ ...target, serial, devices: [serial] })).toThrow(/serial/i);
    });

  it.each([
    { devices: [] },
    { devices: ['emulator-55540'] },
    { devices: [target.serial, target.serial] },
    { devices: [target.serial, null] },
    { devices: [target.serial, ,] },
    { devices: [target.serial, 'emulator-5556 offline'] },
    { devices: target.serial },
    { devices: undefined },
  ])('requires an unambiguous serial in the current inventory %j', ({ devices }) => {
    expect(() => validateTarget({ ...target, devices })).toThrow(/serial/i);
  });

  it.each([
    'com.lofuyu.borderledger', 'com.lofuyu.borderledger.debug', target.packageName + '.other',
    target.packageName + ';echo success', target.packageName + ' ', null,
  ])('refuses a production or unapproved package %j', packageName => {
    expect(() => validateTarget({ ...target, packageName })).toThrow(/package/i);
  });

  it.each([
    'http://127.0.0.1', 'http://127.0.0.1:1023', 'http://127.0.0.1:65536', 'http://127.0.0.1:048761',
    'http://127.1:48761', 'http://127.0.0.1.example.invalid:48761', 'http://example.invalid:48761',
    'https://127.0.0.1:48761', 'http://user@127.0.0.1:48761', target.origin + '@example.invalid',
    target.origin + '/path', target.origin + '?x', target.origin + '#ok', target.origin + '\n', [target.origin],
  ].map(origin => ({ origin })))('refuses a noncanonical or external QA origin %j', ({ origin }) => {
    expect(() => validateTarget({ ...target, origin })).toThrow(/origin/i);
  });

  it('rechecks the selected device after interruption without falling back to another one', () => {
    const devices = [...target.devices];
    const retry = () => validateTarget({ ...target, devices });
    expect(retry).not.toThrow();
    devices.pop();
    expect(retry).toThrow(/serial/i);
    devices.push(target.serial);
    expect(retry).not.toThrow();
  });
});
