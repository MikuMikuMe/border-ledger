import { expect, it } from 'vitest';
import { correlate } from '../scripts/qa/pulse/timing.mjs';

const key = { id: 'q1', route: 'picker', revision: 8 };
const input = { ...key, kind: 'input', at: 10, action: 'query', previousRevision: 7, previous: 'Food', expected: 'Coffee' };
const feedback = { ...key, kind: 'feedback', at: 11 };
const row = { ...key, kind: 'usable', at: 15, focused: true, selectable: true, content: 'Coffee', frameId: 'f1' };
const frame = { id: 'q1', frameId: 'f1', at: 17, source: 'frame-timeline' };
const trace = { host: 'android-launcher', events: [input, feedback, row], frames: [frame] };

it('joins a frame to the matching usable row and measures each milestone separately', () => {
  expect(correlate(trace)).toMatchObject({ total: 1, usable: 1, presented: 1, samples: [
    { id: 'q1', action: 'query', status: 'presented', feedbackMs: 1, usableMs: 5, presentedMs: 7, frameId: 'f1' },
  ] });
});

it.each(['probe', 'raf'])('never promotes %s to a presentation timestamp', source => {
  const result = correlate({ ...trace, frames: [{ ...frame, source }] });
  expect(result).toMatchObject({ total: 1, usable: 1, presented: 0, samples: [{ status: 'probe' }] });
  expect(result.samples[0]).not.toHaveProperty('presentedMs');
});

it.each([
  { selectable: false }, { focused: 'true' }, { focused: false }, { route: 'activity' }, { content: 'Search' },
  { revision: 7 }, { at: 10 }, { at: NaN }, { id: undefined }, { id: 'q2' }, { frameId: 'f2' },
])('rejects unusable or unmatched results %j', change => {
  expect(correlate({ ...trace, events: [input, feedback, { ...row, ...change }] }))
    .toMatchObject({ total: 1, usable: 0, presented: 0 });
});

it.each([
  [input], [input, row], [input, feedback, { ...key, kind: 'request', at: 12 }],
  [input, feedback, row, row], [input, feedback, { ...key, kind: 'cancel', at: 13 }, row],
  [{ ...input, previousRevision: 8 }, feedback, row], [{ ...input, previous: 'Coffee' }, feedback, row],
  [{ ...input, id: '../injected' }, feedback, row], [{ ...input, id: null }, feedback, row],
  [input, { ...feedback, at: 9 }, row], [input, { ...feedback, route: 'activity' }, row],
].map(events => ({ events })))('keeps failed inputs in the denominator %#', ({ events }) => {
  expect(correlate({ ...trace, events })).toMatchObject({ total: 1, usable: 0, presented: 0 });
});

it.each([[], [frame, frame], [{ ...frame, at: 14 }], [{ ...frame, id: 'other' }], [{ ...frame, source: 'ok' }]])
  ('requires an unambiguous, ordered frame join %#', (...frames) => {
    expect(correlate({ ...trace, frames })).toMatchObject({ total: 1, usable: 0, presented: 0 });
  });

it('rejects a superseded reply even when it matches its original input and retry succeeds', () => {
  const retry = { id: 'retry', revision: 9 };
  const events = [input, feedback, { ...input, ...retry, at: 12 }, { ...feedback, ...retry, at: 13 },
    row, { ...row, ...retry, frameId: 'f2', at: 18 }];
  const frames = [frame, { ...frame, id: retry.id, frameId: 'f2', at: 20 }];
  expect(correlate({ ...trace, events, frames })).toMatchObject({
    total: 2, usable: 1, presented: 1, samples: [{ status: 'failed' }, { status: 'presented' }],
  });
});

it('does not accept unknown hosts or empty and malformed traces', () => {
  for (const invalid of [null, {}, { ...trace, host: 'unknown' }, { ...trace, events: [] }, { ...trace, events: [null] }]) {
    expect(() => correlate(invalid)).toThrow();
  }
});
it('rejects marker injection and duplicate inputs', () => {
  const events = [input, { ...feedback, kind: 'feedback/usable' }];
  expect(correlate({ ...trace, events })).toMatchObject({ total: 1, usable: 0 });
  expect(correlate({ ...trace, events: [input, ...trace.events] })).toMatchObject({ total: 2, usable: 0 });
});

it('retains independently observed feedback when a request is dropped', () => {
  const events = [input, feedback, { ...key, kind: 'request', at: 14 }];
  const result = correlate({ ...trace, events, frames: [] });
  expect(result.samples).toEqual([
    { id: 'q1', action: 'query', status: 'failed', reason: 'incomplete sequence', feedbackMs: 1 },
  ]);
});

it('rejects non-monotonic inputs, including a retry timestamp earlier than the prior gesture', () => {
  const events = [{ ...input, id: 'earlier', at: 12 }, ...trace.events];
  expect(() => correlate({ ...trace, events })).toThrow('Input order');
});
