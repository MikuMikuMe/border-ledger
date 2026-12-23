import {useId} from 'react';
import {pulseMark} from '../shared/ui/pulse';

export function PulseMark() {
  const id = useId();
  const tone = (line: number, end: 0 | 1) => ({stopColor: `light-dark(${pulseMark.light[line][end]}, ${pulseMark.dark[line][end]})`});
  return <svg className="brand-mark" aria-hidden="true" viewBox="0 0 24 24">
    {pulseMark.paths.map((path, line) => <g key={line}>
      <linearGradient id={id + line}><stop offset="0" style={tone(line, 0)}/><stop offset="1" style={tone(line, 1)}/></linearGradient>
      <path d={path} fill={`url(#${id + line})`}/>
    </g>)}
  </svg>;
}
