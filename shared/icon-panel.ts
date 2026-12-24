import type {IconGeneration} from './icon-generation';
import {toolMessages} from './pulse-tools';
import {getSymbol} from './category-symbols';

type Copy=(key:string)=>string;
type Action={label:string;run():void;disabled?:boolean;primary?:boolean};

function failureLines({error}:IconGeneration,text:Copy){
  if(!error)return [];
  const {code,mayHaveBeenCharged,requestId,retryAfterSeconds,reason,providerCode}=error;
  const messages:Record<string,string>={...toolMessages,
    not_configured:'Set up OpenAI in provider settings first.',invalid_request:'Review the public fields for this tool.',
    preview_changed:'Could not save. Go back and refresh categories.'};
  const lines=[text(Object.hasOwn(messages,code)?messages[code]:messages.unavailable)];
  if(error.source==='provider'){
    for(const value of [reason,providerCode,requestId])if(value)lines.push(value);
    if(retryAfterSeconds)lines.push(retryAfterSeconds+' s');
  }
  if(mayHaveBeenCharged&&!['timeout','stopped'].includes(code))lines.push(text('OpenAI may have charged for this request.'));
  return lines;
}

const presetPrimaryCodes=new Set(['invalid_result','incomplete','refused','unsupported_tool']);

function errorActions(editor:IconGeneration,text:Copy){
  const preset={label:text('Suggest a preset'),run:()=>editor.start('icon_suggestion')};
  const retry={label:text('Try again'),run:()=>editor.retry(),primary:!presetPrimaryCodes.has(editor.error?.code??'')};
  const keep={label:text('Keep current'),run:()=>editor.keep()};
  if(presetPrimaryCodes.has(editor.error?.code??''))return [{...preset,primary:true},retry,keep];
  return [retry,preset,keep];
}

function reviewLines(editor:IconGeneration,text:Copy){
  const {model,prompt,options,endpoint}=editor.review!.disclosure;
  const models=options.type==='image_generation'?[model,options.model]:[model];
  return [text('OpenAI may charge for this request. Access is unverified.'),models.join(' · '),endpoint,
    text('No reference image'),text('Exact prompt'),prompt];
}

export function technicalLines(editor:IconGeneration,text:Copy){
  const {options,deadlineMs,maxOutputTokens}=editor.review!.disclosure;
  const image=options.type==='image_generation'?[
    text('Generate image')+' · '+options.size+' '+options.output_format.toUpperCase(),
    text('Background')+' · '+text(options.background),
    text('Quality')+' · '+text(options.quality),
  ]:[];
  return [...image,text('Time limit')+' · '+deadlineMs/1000+' s',text('Output limit')+' · '+maxOutputTokens+' '+text('tokens')];
}

export function panelLines(editor:IconGeneration,text:Copy){
  const labels:Partial<Record<IconGeneration['stage'],string>>={
    delete:'Done will delete this icon and restore the suggestion.',
    concept:'Use a generic object. Leave out names and private details.',
    previewing:'Reviewing…',saving:'Saving…',
  };
  const label=labels[editor.stage];
  if(label)return [text(label)];
  switch(editor.stage){
    case 'review':return reviewLines(editor,text);
    case 'waiting':return [text(editor.tool==='image_generation'?'Generating your icon…':'Finding a match…')];
    case 'error':return failureLines(editor,text);
    case 'result':return editor.suggestion?[text(getSymbol(editor.suggestion.key)!.label),editor.suggestion.reason]:[text('Check both sizes before saving.')];
    default:return [];
  }
}

export type PanelAction=Action&{subtitle?:string};

export function panelActions(editor:IconGeneration,text:Copy,custom:boolean):PanelAction[]{
  const keep={label:text('Keep current'),run:()=>editor.keep()};
  const retry={label:text('Try again'),run:()=>editor.retry()};
  const use={label:text('Use icon'),run:()=>void editor.use(),primary:true,disabled:!!editor.custom&&!editor.checked};
  const stop={label:text('Stop'),run:()=>editor.stop()};
  const actions:Record<IconGeneration['stage'],PanelAction[]>={
    idle:[
      {label:text('Generate an icon'),subtitle:text('Preview before you use it'),run:()=>editor.start('image_generation'),primary:true},
      {label:text('Suggest a preset'),run:()=>editor.start('icon_suggestion')},
      ...custom?[{label:text('Delete custom icon'),run:()=>editor.remove()}]:[],
    ],
    delete:[{label:text('Delete custom icon'),run:()=>void editor.use()},keep],
    concept:[{label:text('Send to OpenAI'),run:()=>void editor.preview(),primary:true,disabled:!editor.concept.trim()},keep],
    review:[{label:text('Send to OpenAI'),run:()=>void editor.confirm(),primary:true},keep],
    previewing:[stop],waiting:[stop],result:[use,retry,keep],error:errorActions(editor,text),saving:[],
  };
  return actions[editor.stage];
}
