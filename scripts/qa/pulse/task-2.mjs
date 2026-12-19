import { createFixture, validateFixture } from './fixture.mjs';

export function happy({ fixture, check }) {
  const other = createFixture({ rows: 50, seed: 'candidate' });
  validateFixture(other);
  check('matching transactions and IDs', fixture.transactions, other.transactions);
  check('matching money', fixture.oracle, other.oracle);
  check('matching clock', fixture.clock, other.clock);
  check('distinct storage', fixture.storageId !== other.storageId, true);
  return {
    rows: fixture.transactions.length, totalCents: fixture.oracle.totalCents,
    clock: fixture.clock, storageIds: [fixture.storageId, other.storageId],
  };
}

function refused(operation) {
  try {
    operation();
    return false;
  } catch {
    return true;
  }
}

export function failure({ fixture, origin, validateTarget, check }) {
  const target = {
    serial: 'emulator-5554', devices: ['emulator-5554'], packageName: 'com.lofuyu.borderledger.probeprofile', origin,
  };
  validateTarget(target);
  const rejected = changes => refused(() => validateTarget({ ...target, ...changes }));
  check('production package refused', rejected({ packageName: 'com.lofuyu.borderledger' }), true);
  check('external origin refused', rejected({ origin: 'https://external.invalid' }), true);
  check('unknown serial refused', rejected({ serial: 'emulator-5556' }), true);
  const corrupt = structuredClone(fixture);
  corrupt.oracle.totalCents++;
  check('corrupt total refused', refused(() => validateFixture(corrupt)), true);
  return { syntheticTarget: target, rejectedTargets: 3, rejectedFixtures: 1 };
}
