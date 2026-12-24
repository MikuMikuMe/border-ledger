import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
// @ts-expect-error A plain script that people run by hand.
import {judge} from '../scripts/qa/pulse/smooth.mjs';

const report=(frames:number,missed:number,p95:number,p99=20)=>`Total frames rendered: ${frames}
Janky frames: 0 (0.00%)
95th percentile: ${p95}ms
99th percentile: ${p99}ms
Number Frame deadline missed: ${missed}`;

it('passes a smooth action and names each limit another one breaks',()=>{
  expect(judge(report(1000,13,11)).problems).toEqual([]);
  expect(judge(report(1000,50,11)).problems).toEqual(['missed 5.0% of deadlines, limit 5%']);
  expect(judge(report(1000,0,34)).problems).toEqual(['p95 34 ms, limit 33 ms']);
  expect(judge(report(1000,0,11,700)).problems).toEqual(['a frozen frame, p99 700 ms']);
});
it('never passes an action that did not run',()=>{
  expect(judge(report(0,0,0)).problems[0]).toContain('did not run');
  expect(judge('No process found').problems).toHaveLength(4);
});
// Agents read these files first. Without the rule there, the next version forgets it.
it('keeps the design and smoothness rules where every agent starts',()=>{
  expect(readFileSync('AGENTS.md','utf8')).toContain('docs/design/agreed/');
  expect(readFileSync('AGENTS.md','utf8')).toContain('scripts/qa/pulse/smooth.mjs');
  expect(readFileSync('CLAUDE.md','utf8')).toContain('@AGENTS.md');
  expect(readFileSync('DESIGN.md','utf8')).toContain('Required in every version');
});
it('records the shipped missing-rate headlines as the owner’s newer decision',()=>{
  const agreed=readFileSync('docs/design/agreed/README.md','utf8');
  expect(agreed).toContain('December 24, 2026: the missing-rate headlines');
  expect(agreed).toContain('"Total is not complete"');
  expect(agreed).toContain('Can’t convert these amounts yet');
  expect(agreed).toContain('"Conversion unavailable"');
});
