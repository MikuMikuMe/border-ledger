import {unknownAmounts} from './ai-amounts';
import {publicSearch} from './public-search';
import {parseLooks} from './ask-tools';
import {noteText} from '../shared/pulse-preferences';
import type {AskReply} from '../shared/pulse-operations';

function text(value:unknown,limit:number){
  if(typeof value!=='string')return '';
  return value.replace(/[*_#`]{1,3}/g,'').replace(/[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,limit);
}
function note(value:unknown){
  try{return value?noteText(value):null;}catch{return null;}
}
function hasAnswer(value:unknown):value is {answer:string}&Record<string,unknown>{
  return Boolean(value)&&typeof value==='object'&&typeof (value as {answer?:unknown}).answer==='string';
}
function parsed(raw:string):Record<string,unknown>|null{
  // Some replies lose their first characters. The answer is then everything before the next field.
  const cut=raw.search(/",\s*"next"\s*:/),start=raw.indexOf('{'),end=raw.lastIndexOf('}');
  try{
    const value=JSON.parse(raw.slice(start,end+1));
    if(hasAnswer(value))return value;
  }catch{/* Read what is left of it below. */}
  const plain=(value:string)=>({answer:value.replace(/\\n/g,' ').replace(/\\"/g,'"')});
  // Others lose their end.
  const whole=/"answer"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw);
  if(whole)return plain(whole[1]);
  return cut>0&&start<0?plain(raw.slice(0,cut)):null;
}

const words=(value:string)=>value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function wantedLooks(raw:string){
  const start=raw.indexOf('{'),end=raw.lastIndexOf('}');
  try{return start<0?[]:parseLooks((JSON.parse(raw.slice(start,end+1)) as {look?:unknown}).look);}catch{return [];}
}
const broken=/^\s*(?:`|\{|\[)|"(?:answer|look|next)"/;
function nextQuestions(value:unknown){
  return Array.isArray(value)?value.map(item=>text(item,120)).filter(Boolean).slice(0,3):[];
}
export function askReply(raw:string,prompt:string,done:Pick<AskReply,'steps'|'sources'>={steps:[],sources:[]},typed=''):AskReply{
  // Broken JSON is not an answer.
  const data:Record<string,unknown>=parsed(raw)??(broken.test(raw)?{}:{answer:raw}),answer=text(data.answer,4000);
  if(!answer)throw Error('Provider returned no readable answer');
  const known=note(data.remember);
  return {answer,next:nextQuestions(data.next),remember:known&&words(prompt).includes(words(known))?null:known,unchecked:unknownAmounts(answer,prompt,typed),search:publicSearch(data.search),...done};
}
