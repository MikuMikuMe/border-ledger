const probePackages = [
  'com.lofuyu.borderledger.probe',
  'com.lofuyu.borderledger.probeprofile',
  'com.lofuyu.borderledger.languageqa',
];

function isSelectedEmulator(serial, devices) {
  if (!Array.isArray(devices)) return false;
  const match = typeof serial === 'string' && /^emulator-([1-9]\d{0,4})$/.exec(serial);
  if (!match || Number(match[1]) > 65535) return false;

  const inventory = new Set();
  for (const id of devices) {
    if (typeof id !== 'string' || !/^\S+$/.test(id)) return false;
    inventory.add(id);
  }
  return inventory.size === devices.length && inventory.has(serial);
}

function isLocalOrigin(origin) {
  const match = typeof origin === 'string' && /^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})$/.exec(origin);
  return match && Number(match[1]) >= 1024 && Number(match[1]) <= 65535;
}

// The caller owns the bound loopback port and supplies fresh online serials from a trusted inventory.
export function validateTarget({ serial, packageName, origin, devices }) {
  if (!isSelectedEmulator(serial, devices)) throw new Error('Select a recognized emulator serial');
  if (!probePackages.includes(packageName)) throw new Error('Only isolated QA packages are allowed');
  if (!isLocalOrigin(origin)) throw new Error('Select a loopback QA origin with an explicit port');
}
