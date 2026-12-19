import { describe, expect, it, vi } from 'vitest';
import { SessionCoordinator, type DisplaySnapshot, type SessionPort } from '../mobile/src/features/auth/SessionCoordinator';
import type { SafeSessionSnapshot } from '../mobile/src/features/auth/authModel';

const signedOut: SafeSessionSnapshot = {
  state: 'signed_out', expiresAt: null, pendingDestination: null, reason: null,
  pendingRevocations: 0, environment: 'sandbox',
};
const display: DisplaySnapshot = { appearanceMode: 'System', filter: 'All', reducedMotion: false };

function fixture() {
  let sessionListener: ((value: SafeSessionSnapshot) => void) | undefined;
  let displayListener: ((value: DisplaySnapshot) => void) | undefined;
  const removeSession = vi.fn();
  const removeDisplay = vi.fn();
  const session: SessionPort = {
    getSnapshot: vi.fn(async () => signedOut),
    refreshOnResume: vi.fn(async () => signedOut),
    beginLogin: vi.fn(async () => ({ ...signedOut, state: 'awaiting_browser' } as SafeSessionSnapshot)),
    signOut: vi.fn(async () => signedOut),
    consumePendingDestination: vi.fn(async () => '/capture'),
    onStateChanged: vi.fn((listener) => { sessionListener = listener; return { remove: removeSession }; }),
  };
  const preferences = {
    getSnapshot: vi.fn(async () => display),
    updateDisplay: vi.fn(async (value: DisplaySnapshot) => value),
    onChanged: vi.fn((listener: (value: DisplaySnapshot) => void) => { displayListener = listener; return { remove: removeDisplay }; }),
  };
  const coordinator = new SessionCoordinator(session, preferences);
  return { coordinator, session, preferences, removeSession, removeDisplay,
    emitSession: (value: SafeSessionSnapshot) => sessionListener?.(value),
    emitDisplay: (value: DisplaySnapshot) => displayListener?.(value) };
}

const owner: SafeSessionSnapshot = {...signedOut,state:'signed_in',userId:'a',ledgerId:'one',sessionEpoch:'a1'};
const intermediate = ['direct','resume failure','storage_failure','restoring','signing_in','awaiting_browser','exchanging','callback_rejected','refreshing'] as const;
const endings = ['signed_out','expired','logout','failed logout','new owner','new ledger','new epoch','recovery'] as const;

async function interruptSession(f:ReturnType<typeof fixture>, via:typeof intermediate[number]) {
  if (via === 'direct') return;
  if (via !== 'resume failure') return f.emitSession({...signedOut,state:via});
  vi.mocked(f.session.refreshOnResume).mockRejectedValueOnce(new Error('temporary'));
  await f.coordinator.resume();
  expect(f.coordinator.current().route).toBe('login');
}

async function settleSession(f:ReturnType<typeof fixture>, end:typeof endings[number]) {
  switch(end) {
    case 'new owner': return f.emitSession({...owner,userId:'b'});
    case 'new ledger': return f.emitSession({...owner,ledgerId:'two'});
    case 'new epoch': return f.emitSession({...owner,sessionEpoch:'a2'});
    case 'failed logout':
      vi.mocked(f.session.signOut).mockRejectedValueOnce(new Error('offline'));
      return f.coordinator.signOut();
    case 'logout': return f.coordinator.signOut();
    case 'recovery': return;
    default: return f.emitSession({...signedOut,state:end});
  }
}

describe('SessionCoordinator', () => {
  it('clears owner fields during failed resume while preserving authenticated recovery',async()=>{
    const f=fixture();
    vi.mocked(f.session.getSnapshot).mockResolvedValueOnce(owner);
    await f.coordinator.start();
    await interruptSession(f,'resume failure');
    const {userId,ledgerId,sessionEpoch}=f.coordinator.current().session;
    expect([userId,ledgerId,sessionEpoch]).toEqual([undefined,undefined,undefined]);
    f.emitSession(owner);
    expect(f.coordinator.current()).toMatchObject({route:'shell',session:owner});
  });

  it.each(intermediate.flatMap(via=>endings.map(end=>({via,end}))))('binding after $via followed by $end',async({via,end})=>{
    const f=fixture();
    vi.mocked(f.session.getSnapshot).mockResolvedValueOnce(owner);
    await f.coordinator.start();
    await interruptSession(f,via);
    await settleSession(f,end);
    const settled=f.coordinator.current();
    f.emitSession(owner);
    if (end==='recovery') expect(f.coordinator.current()).toMatchObject({route:'shell',session:owner});
    else expect(f.coordinator.current()).toBe(settled);
    f.emitSession({...owner,sessionEpoch:'fresh'});
    expect(f.coordinator.current()).toMatchObject({route:'shell',session:{sessionEpoch:'fresh'}});
    f.coordinator.dispose();
  });

  it.each(['resume','initial','login'] as const)('invalidates a pending %s read when a later resume finishes',async source=>{
    const f=fixture();
    let resolve!:(session:SafeSessionSnapshot)=>void;
    const pending=new Promise<SafeSessionSnapshot>(finish=>{resolve=finish;});
    if(source!=='initial')await f.coordinator.start();
    if(source==='resume')vi.mocked(f.session.refreshOnResume).mockReturnValueOnce(pending);
    if(source==='initial')vi.mocked(f.session.getSnapshot).mockReturnValueOnce(pending);
    if(source==='login')vi.mocked(f.session.beginLogin).mockReturnValueOnce(pending);
    const first=source==='resume'?f.coordinator.resume():source==='initial'?f.coordinator.start():f.coordinator.beginLogin(false);
    await f.coordinator.resume();
    resolve(owner);
    await first;
    expect(f.coordinator.current()).toMatchObject({route:'login',session:signedOut});
    expect(f.session.consumePendingDestination).not.toHaveBeenCalled();
  });

  it.each(['older fails','newer fails'] as const)('uses the latest resume even when the %s',async outcome=>{
    const f=fixture();
    await f.coordinator.start();
    f.emitSession(owner);
    let complete!:()=>void;
    const fresh={...owner,sessionEpoch:'fresh'};
    const resume=vi.mocked(f.session.refreshOnResume);
    resume.mockImplementationOnce(()=>new Promise((resolve,reject)=>{
      complete=()=>outcome==='older fails'?reject(new Error('stale')):resolve(owner);
    }));
    if(outcome==='older fails')resume.mockResolvedValueOnce(fresh);
    else resume.mockRejectedValueOnce(new Error('temporary'));
    const older=f.coordinator.resume();
    await f.coordinator.resume();
    complete();
    await older;
    if(outcome==='older fails')expect(f.coordinator.current()).toMatchObject({route:'shell',session:fresh});
    else expect(f.coordinator.current()).toMatchObject({route:'login',session:{state:'storage_failure'}});
  });

  it('loads safe native snapshots and subscribes to typed changes', async () => {
    const f = fixture();
    await f.coordinator.start();
    expect(f.coordinator.current()).toMatchObject({ session: signedOut, display, destination: 'overview' });

    f.emitDisplay({ ...display, reducedMotion: true });
    expect(f.coordinator.current().display.reducedMotion).toBe(true);
  });

  it('does not let late initial snapshots overwrite newer native events', async () => {
    const f = fixture();
    let resolveSession!: (value: SafeSessionSnapshot) => void;
    let resolveDisplay!: (value: DisplaySnapshot) => void;
    f.session.getSnapshot = vi.fn(() => new Promise<SafeSessionSnapshot>((resolve) => { resolveSession = resolve; }));
    f.preferences.getSnapshot = vi.fn(() => new Promise<DisplaySnapshot>((resolve) => { resolveDisplay = resolve; }));

    const starting = f.coordinator.start();
    const signedIn = { ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session' } as SafeSessionSnapshot;
    f.emitSession(signedIn);
    expect(f.coordinator.current().displayReady).toBeFalsy();
    f.emitDisplay({ ...display, reducedMotion: true });
    expect(f.coordinator.current().displayReady).toBe(true);
    resolveSession(signedOut);
    resolveDisplay(display);
    await starting;

    expect(f.coordinator.current().session.state).toBe('signed_in');
    expect(f.coordinator.current().display.reducedMotion).toBe(true);
  });

  it('allows a system-themed first frame when optional display storage fails', async () => {
    const f = fixture();
    f.preferences.getSnapshot.mockRejectedValueOnce(new Error('unavailable'));
    await f.coordinator.start();
    expect(f.coordinator.current()).toMatchObject({displayReady: true, display});
  });

  it('maps native restore and resume failures to a locked storage-failure state', async () => {
    const f = fixture();
    f.session.getSnapshot = vi.fn(async () => { throw new Error('native restore failed'); });
    f.session.refreshOnResume = vi.fn(async () => { throw new Error('native resume failed'); });

    await expect(f.coordinator.start()).resolves.toBeUndefined();
    expect(f.coordinator.current().session).toMatchObject({ state: 'storage_failure' });
    await expect(f.coordinator.resume()).resolves.toBeUndefined();
    expect(f.coordinator.current().session).toMatchObject({ state: 'storage_failure' });
  });

  it('starts browser sign-in with the explicit capture destination and selected duration', async () => {
    const f = fixture();
    await f.coordinator.start();
    await f.coordinator.beginLogin(false);
    expect(f.session.beginLogin).toHaveBeenCalledWith(false, '/capture');
    expect(f.coordinator.current().session.state).toBe('awaiting_browser');
  });

  it('keeps a callback event that arrives before the browser-launch promise resolves', async () => {
    const f = fixture();
    let resolveLaunch!: (value: SafeSessionSnapshot) => void;
    f.session.beginLogin = vi.fn(() => new Promise<SafeSessionSnapshot>((resolve) => { resolveLaunch = resolve; }));
    await f.coordinator.start();

    const launching = f.coordinator.beginLogin(false);
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' });
    resolveLaunch({ ...signedOut, state: 'awaiting_browser' });
    await launching;

    expect(f.coordinator.current().session.state).toBe('signed_in');
    await vi.waitFor(() => expect(f.coordinator.current().destination).toBe('capture'));
  });

  it('refreshes on resume and consumes a signed-in destination once per sign-in transition', async () => {
    const f = fixture();
    await f.coordinator.start();
    await f.coordinator.resume();
    expect(f.session.refreshOnResume).toHaveBeenCalledTimes(1);

    const signedIn = { ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' } as SafeSessionSnapshot;
    f.emitSession(signedIn);
    await vi.waitFor(() => expect(f.coordinator.current().destination).toBe('capture'));
    f.emitSession(signedIn);
    await Promise.resolve();
    expect(f.session.consumePendingDestination).toHaveBeenCalledTimes(1);
  });

  it('locks immediately during sign-out and rejects a late resume and duplicate sign-out', async () => {
    const f = fixture();
    await f.coordinator.start();
    const owner: SafeSessionSnapshot = {...signedOut, state:'signed_in', userId:'a', ledgerId:'ledger', sessionEpoch:'epoch'};
    f.emitSession(owner);
    let finishResume!: (value: SafeSessionSnapshot) => void;
    let finishSignOut!: (value: SafeSessionSnapshot) => void;
    vi.mocked(f.session.refreshOnResume).mockImplementationOnce(() => new Promise(resolve=>{finishResume=resolve;}));
    vi.mocked(f.session.signOut).mockImplementationOnce(() => new Promise(resolve=>{finishSignOut=resolve;}));
    const resume = f.coordinator.resume();
    const leaving = f.coordinator.signOut();
    expect(f.coordinator.current()).toMatchObject({route:'login', session:{state:'signing_out'}});
    void f.coordinator.signOut();
    finishResume(owner);
    await resume;
    f.emitSession(owner);
    expect(f.coordinator.current().route).toBe('login');
    expect(f.session.signOut).toHaveBeenCalledTimes(1);
    finishSignOut(signedOut);
    await leaving;
    expect(f.coordinator.current().session.state).toBe('signed_out');
  });

  it('rejects a late resume after device revocation and resets destinations across equal epochs', async () => {
    const f=fixture();
    await f.coordinator.start();
    const owner: SafeSessionSnapshot = {...signedOut, state:'signed_in', userId:'a', ledgerId:'one', sessionEpoch:'epoch'};
    f.emitSession(owner);
    await vi.waitFor(()=>expect(f.coordinator.current().destination).toBe('capture'));
    vi.mocked(f.session.consumePendingDestination).mockResolvedValueOnce(null);
    f.emitSession({...owner,ledgerId:'two'});
    expect(f.coordinator.current().destination).toBe('overview');
    vi.mocked(f.session.refreshOnResume).mockResolvedValueOnce(owner);
    const resumed=f.coordinator.resume();
    f.emitSession({...signedOut,state:'expired',reason:'Revoked'});
    await resumed;
    expect(f.coordinator.current()).toMatchObject({route:'login',session:{state:'expired'}});
  });

  it('rejects retired session events after settled sign-out without suppressing a new login', async () => {
    const f = fixture();
    const original: SafeSessionSnapshot = {...signedOut,state:'signed_in',userId:'a',ledgerId:'one',sessionEpoch:'a1'};
    vi.mocked(f.session.getSnapshot).mockResolvedValueOnce(original);
    await f.coordinator.start();
    await f.coordinator.signOut();
    expect(f.coordinator.current().route).toBe('login');
    const changed=vi.fn();
    f.coordinator.listen(changed);
    f.emitSession(original);
    expect(changed).not.toHaveBeenCalled();
    expect(f.coordinator.current()).toMatchObject({route:'login',session:{state:'signed_out'}});
    expect(f.session.consumePendingDestination).toHaveBeenCalledTimes(1);

    await f.coordinator.beginLogin(false);
    f.emitSession(original);
    expect(f.coordinator.current().session.state).toBe('awaiting_browser');
    f.emitSession({...original,sessionEpoch:'a2'});
    expect(f.coordinator.current()).toMatchObject({route:'shell',session:{sessionEpoch:'a2'}});
    expect(f.session.consumePendingDestination).toHaveBeenCalledTimes(2);
  });

  it('ignores retired ledger and owner callbacks after replacement or revocation', async () => {
    const f=fixture();
    await f.coordinator.start();
    const original:SafeSessionSnapshot={...signedOut,state:'signed_in',userId:'a',ledgerId:'one',sessionEpoch:'a1'};
    const second={...original,ledgerId:'two'};
    const third={...original,userId:'b',sessionEpoch:'b1'};
    f.emitSession(original);
    f.emitSession(second);
    f.emitSession(original);
    expect(f.coordinator.current().session).toEqual(second);
    f.emitSession(third);
    f.emitSession(second);
    f.emitSession(original);
    expect(f.coordinator.current().session).toEqual(third);
    f.emitSession({...signedOut,state:'expired',reason:'Revoked'});
    f.emitSession(third);
    expect(f.coordinator.current().route).toBe('login');
    expect(f.session.consumePendingDestination).toHaveBeenCalledTimes(3);
  });

  it('signs out natively and releases event subscriptions', async () => {
    const f = fixture();
    await f.coordinator.start();
    await f.coordinator.signOut();
    expect(f.session.signOut).toHaveBeenCalledTimes(1);
    f.coordinator.dispose();
    expect(f.removeSession).toHaveBeenCalledTimes(1);
    expect(f.removeDisplay).toHaveBeenCalledTimes(1);
  });

  it('keeps the non-Overview destination across token refresh instead of consuming it again', async () => {
    const f = fixture();
    f.session.consumePendingDestination = vi.fn()
      .mockResolvedValueOnce('/capture')
      .mockResolvedValue(null);
    await f.coordinator.start();
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' });
    await vi.waitFor(() => expect(f.coordinator.current().destination).toBe('capture'));

    f.emitSession({ ...signedOut, state: 'refreshing' });
    expect(f.coordinator.current().route).toBe('shell');
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session' });
    await Promise.resolve();

    expect(f.coordinator.current().destination).toBe('capture');
    expect(f.coordinator.current().route).toBe('shell');
    expect(f.session.consumePendingDestination).toHaveBeenCalledTimes(1);
  });

  it('resets navigation when signed-in identity changes without a signed-out event', async () => {
    const f = fixture();
    await f.coordinator.start();
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'a', ledgerId: 'a-ledger', sessionEpoch: 'a-session', pendingDestination: '/capture' });
    await vi.waitFor(() => expect(f.coordinator.current().destination).toBe('capture'));
    f.session.consumePendingDestination = vi.fn(async () => null);
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'b', ledgerId: 'b-ledger', sessionEpoch: 'b-session' });
    expect(f.coordinator.current().destination).toBe('overview');
    expect(f.coordinator.current().session.userId).toBe('b');
  });

  it('leaves the durable destination for a replacement when disposed before the initial snapshot resolves', async () => {
    const f = fixture();
    let resolveSnapshot!: (value: SafeSessionSnapshot) => void;
    let pendingDestination: string | null = '/capture';
    f.session.getSnapshot = vi.fn(() => new Promise<SafeSessionSnapshot>((resolve) => { resolveSnapshot = resolve; }));
    f.session.consumePendingDestination = vi.fn(async () => {
      const value = pendingDestination;
      pendingDestination = null;
      return value;
    });
    const starting = f.coordinator.start();
    f.coordinator.dispose();
    resolveSnapshot({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' });
    await starting;

    expect(f.session.consumePendingDestination).not.toHaveBeenCalled();
    expect(pendingDestination).toBe('/capture');
    f.session.getSnapshot = vi.fn(async (): Promise<SafeSessionSnapshot> => ({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination }));
    const replacement = new SessionCoordinator(f.session, f.preferences);
    await replacement.start();
    await vi.waitFor(() => expect(replacement.current().destination).toBe('capture'));
    replacement.dispose();
  });

  it('ignores an earlier lifecycle snapshot after the same coordinator restarts', async () => {
    const f = fixture();
    let resolveSnapshot!: (value: SafeSessionSnapshot) => void;
    f.session.getSnapshot = vi.fn(() => new Promise<SafeSessionSnapshot>((resolve) => { resolveSnapshot = resolve; }));
    const firstStart = f.coordinator.start();
    f.coordinator.dispose();
    f.session.getSnapshot = vi.fn(async () => signedOut);
    await f.coordinator.start();
    resolveSnapshot({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' });
    await firstStart;

    expect(f.coordinator.current().session.state).toBe('signed_out');
    expect(f.session.consumePendingDestination).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'] as const)('ignores a stale destination %s after a later login transition', async (outcome) => {
    const f = fixture();
    let resolveDestination!: (value: string | null) => void;
    let rejectDestination!: (reason: Error) => void;
    f.session.consumePendingDestination = vi.fn()
      .mockImplementationOnce(() => new Promise<string | null>((resolve, reject) => {
        resolveDestination = resolve;
        rejectDestination = reject;
      }))
      .mockResolvedValue('activity');
    await f.coordinator.start();
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' });
    f.emitSession(signedOut);
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'second-session', pendingDestination: 'activity' });
    await vi.waitFor(() => expect(f.coordinator.current().destination).toBe('activity'));

    if (outcome === 'resolve') resolveDestination('/capture');
    else rejectDestination(new Error('earlier consume failed'));
    await Promise.resolve();
    await Promise.resolve();
    expect(f.coordinator.current().destination).toBe('activity');
    expect(f.coordinator.current().session.state).toBe('signed_in');
  });

  it('ignores an in-flight destination completion after disposal', async () => {
    const f = fixture();
    let resolveDestination!: (value: string | null) => void;
    f.session.consumePendingDestination = vi.fn(() => new Promise<string | null>((resolve) => { resolveDestination = resolve; }));
    await f.coordinator.start();
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' });
    f.coordinator.dispose();
    resolveDestination('/capture');
    await Promise.resolve();
    expect(f.coordinator.current().destination).toBe('overview');
  });

  it('does not consume a destination when a state listener disposes the coordinator', async () => {
    const f = fixture();
    await f.coordinator.start();
    f.coordinator.listen((value) => {
      if (value.session.state === 'signed_in') f.coordinator.dispose();
    });
    f.emitSession({ ...signedOut, state: 'signed_in', userId: 'fixture-owner', ledgerId: 'fixture-ledger', sessionEpoch: 'fixture-session', pendingDestination: '/capture' });
    await Promise.resolve();
    expect(f.session.consumePendingDestination).not.toHaveBeenCalled();
  });
});
