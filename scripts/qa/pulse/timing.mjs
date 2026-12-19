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

function eventError(input, event, last) {
  if (event.route !== input.route) return 'wrong route';
  if (event.revision !== input.revision) return 'wrong revision';
  if (!validTime(event.at) || event.at < last) return 'invalid timestamp';
  if (event.kind === 'cancel') return 'cancelled';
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
  if (row.selectable !== true) return 'missing selectable row';
  if (row.content !== input.expected) return 'wrong content';
  if (['picker', 'query'].includes(input.action) && row.focused !== true) return 'missing focus';
}

function joinedFrame(row, frames) {
  if (!validId(row.frameId) || frames?.length !== 1) return;
  const [frame] = frames;
  if (frame.id !== row.id || !sources.includes(frame.source)) return;
  if (validTime(frame.at) && frame.at >= row.at) return frame;
}

function measure(input, events, frames, next) {
  const id = validId(input.id) ? input.id : null;
  const action = actions.includes(input.action) ? input.action : null;
  const sample = { id, action };
  const fail = reason => ({ ...sample, status: 'failed', reason });
  if (!validInput(input)) return fail('invalid input');
  const error = validateEvents(input, events, sample);
  if (error) return fail(error);
  const row = events.find(event => event.kind === 'usable');
  const mismatch = validateRow(input, row);
  if (mismatch) return fail(mismatch);
  const frame = joinedFrame(row, frames.get(row.frameId));
  if (!frame) return fail('unmatched frame');
  if (next && next.at <= frame.at) return fail('superseded');
  return completed({ ...sample, frameId: frame.frameId, usableMs: row.at - input.at }, frame, input.at);
}

function completed(sample, frame, start) {
  if (['raf', 'probe'].includes(frame.source)) return { ...sample, status: 'probe' };
  return { ...sample, status: 'presented', presentedMs: frame.at - start };
}

function orderedInputs({ host, events, frames }) {
  if (!hosts.includes(host)) throw Error('Invalid host');
  if (![events, frames].every(Array.isArray)) throw Error('Invalid trace');
  const inputs = events.filter(event => event.kind === 'input');
  if (!inputs.length) throw Error('No inputs');
  if (inputs.slice(1).some((input, i) => input.at < inputs[i].at)) throw Error('Input order');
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
