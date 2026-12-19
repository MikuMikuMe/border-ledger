import { isDeepStrictEqual } from 'node:util';

const actions = ['picker', 'query', 'spending', 'activity', 'refresh'];
const hosts = ['android-launcher', 'android-probe', 'web'];
const sources = ['raf', 'probe', 'presentation', 'frame-timeline'];
const validId = value => typeof value === 'string' && /^[\w.-]{1,100}$/.test(value);
const validTime = value => Number.isFinite(value) && value >= 0;

function changedRevision({ previousRevision, revision }) {
  return [previousRevision, revision].every(Number.isSafeInteger) && previousRevision >= 0 && revision > previousRevision;
}

function changedResult({ previous, expected }) {
  return typeof previous === 'string' && typeof expected === 'string'
    && expected.trim() !== '' && previous.trim() !== expected.trim();
}

function validInput(input) {
  return validId(input.id) && actions.includes(input.action) && validId(input.route)
    && changedRevision(input) && changedResult(input);
}

const firstIssue = checks => checks.find(([bad]) => bad)?.[1];
const check = (ok, message) => { if (!ok) throw Error(message); };

function eventError(input, event, last) {
  return firstIssue([
    [event.route !== input.route, 'wrong route'],
    [event.revision !== input.revision, 'wrong revision'],
    [!validTime(event.at) || event.at < last, 'invalid timestamp'],
    [event.kind === 'cancel', 'cancelled'],
  ]);
}

function validateEvents(input, events, sample) {
  let last = input.at;
  for (const event of events) {
    const error = eventError(input, event, last);
    if (error) return error;
    if (event.kind === 'feedback') sample.feedbackMs ??= event.at - input.at;
    last = event.at;
  }
  const sequence = events.filter(event => event.kind !== 'request').map(event => event.kind);
  if (events[0] !== input || !isDeepStrictEqual(sequence, ['input', 'feedback', 'usable'])) return 'incomplete sequence';
}

function validateRow(input, row) {
  return firstIssue([
    [row.selectable !== true, 'missing selectable row'],
    [row.content !== input.expected, 'wrong content'],
    [['picker', 'query'].includes(input.action) && row.focused !== true, 'missing focus'],
  ]);
}

function joinedFrame(row, frames) {
  if (!validId(row.frameId) || frames?.length !== 1) return;
  const [frame] = frames;
  if (frame.id !== row.id || !sources.includes(frame.source)) return;
  if (validTime(frame.at) && frame.at >= row.at) return frame;
}

function verifiedSample(input, events, frames, sample) {
  if (!validInput(input)) return { reason: 'invalid input' };
  const error = validateEvents(input, events, sample);
  if (error) return { reason: error };
  const row = events.find(event => event.kind === 'usable');
  const mismatch = validateRow(input, row);
  if (mismatch) return { reason: mismatch };
  const frame = joinedFrame(row, frames.get(row.frameId));
  return frame ? { row, frame } : { reason: 'unmatched frame' };
}

function measure(input, events, frames, next) {
  const sample = {
    id: validId(input.id) ? input.id : null,
    action: actions.includes(input.action) ? input.action : null,
  };
  const fail = reason => ({ ...sample, status: 'failed', reason });
  const verified = verifiedSample(input, events, frames, sample);
  if (verified.reason) return fail(verified.reason);
  const { row, frame } = verified;
  if (next && next.at <= frame.at) return fail('superseded');
  return completed({ ...sample, frameId: frame.frameId, usableMs: row.at - input.at }, frame, input.at);
}

function completed(sample, frame, start) {
  if (['raf', 'probe'].includes(frame.source)) return { ...sample, status: 'probe' };
  return { ...sample, status: 'presented', presentedMs: frame.at - start };
}

function orderedInputs({ host, events, frames }) {
  check(hosts.includes(host), 'Invalid host');
  check([events, frames].every(Array.isArray), 'Invalid trace');
  const inputs = events.filter(event => event.kind === 'input');
  check(inputs.length > 0, 'No inputs');
  check(!inputs.slice(1).some((input, i) => input.at < inputs[i].at), 'Input order');
  return inputs;
}

// A trace covers a single foreground interaction stream on one monotonic clock.
export function correlate(trace) {
  const inputs = orderedInputs(trace);
  const { events, frames } = trace;
  const byInput = Map.groupBy(events, event => event.id);
  const byFrame = Map.groupBy(frames, frame => frame.frameId);
  const samples = inputs.map((input, index) => measure(input, byInput.get(input.id), byFrame, inputs[index + 1]));
  return {
    total: inputs.length,
    usable: samples.filter(sample => sample.status !== 'failed').length,
    presented: samples.filter(sample => sample.status === 'presented').length,
    samples,
  };
}
