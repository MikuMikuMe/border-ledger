export type PulseTopic = 'groceries'|'restaurants'|'cafes'|'travel';
export type DiscoveryMode='question'|'fact'|'fewer'|'off';
export type PulseValue =
  | {type:'summary';frequency:'weekly'|'monthly'}
  | {type:'trend'|'skip_deals';topic:PulseTopic}
  | {type:'discoveries';mode:DiscoveryMode}
  | {type:'note';text:string}
  | {type:'question';question:'leader'|'payment_count'|'coincidence';period:'week'|'month';watch?:string};
export type PulseSharing = {
  provider:'openai'|'anthropic'|'deepseek'|'azure'; configurationRevision:string;
  merchantSummary:boolean; transactionDetails:boolean;
};
export type PulseMemoryInput = {origin:'explicit'|'approved';value:PulseValue;expiresAt:number;itemId?:string};
export type PulseMemory = PulseMemoryInput & {itemId:string;createdAt:number;lastUsedAt:number|null;revision:number};
export type PulseSettings = {
  userId:string;ledgerId:string;revision:number;forgetGeneration:number;
  defaultScreen:'chart'|'quick_look';learningPaused:boolean;remindersDisabled:boolean;
  sharing:PulseSharing[];memory:PulseMemory[];
};
export type PulsePreference = {defaultScreen:PulseSettings['defaultScreen']}|{learningPaused:boolean}|
  {remindersDisabled:boolean}|{sharing:PulseSharing}|{remember:PulseMemoryInput}|{useItem:string};
type Version = {expectedRevision:number;expectedGeneration:number};
export type PulseEdit = {kind:'edit'} & ((Version & PulsePreference) |
  {expectedRevision:number;defaultScreen:PulseSettings['defaultScreen'];expectedGeneration?:never});
export type PulseForget = {kind:'forget';expectedRevision:number} & (
  {itemId:string;expectedGeneration?:number}|{clearAll:true;expectedGeneration:number});

export function invalidPreference():never {throw new RangeError('Invalid request body');}
function record(value:unknown):value is Record<string,unknown>{
  return !!value && typeof value==='object' && !Array.isArray(value);
}
export function fields(value:unknown,allowed:string[]){
  if(!record(value) || Object.keys(value).some(key=>!allowed.includes(key))) invalidPreference();
  return value;
}
export function integer(value:unknown,min=1){
  if(typeof value!=='number'||!Number.isSafeInteger(value)) invalidPreference();
  if(value<min) invalidPreference();
  return value;
}
function flag(value:unknown){
  return typeof value==='boolean'?value:invalidPreference();
}
function identifier(value:unknown){
  return typeof value==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value)?value:invalidPreference();
}
export function choice<T extends string>(value:unknown,...options:T[]):T{
  return options.find(option=>option===value)??invalidPreference();
}
function screen(value:unknown){return choice(value,'chart','quick_look');}
function scopeId(value:unknown){
  return typeof value==='string' && value.length>0?value:invalidPreference();
}

// Something the person asked Pulse to remember, in their own words. It is data for an AI, so it stays one short plain line.
export function noteText(value:unknown){
  if(typeof value!=='string')invalidPreference();
  const text=value.trim().replace(/\s+/g,' ');
  if(text.length<3||text.length>160)invalidPreference();
  if(/[<>{}\u0000-\u001f\u202a-\u202e\u2066-\u2069]|\d{7,}|https?:/iu.test(text))invalidPreference();
  return text;
}

function questionValue(input:Record<string,unknown>):PulseValue {
  const {period,watch}=fields(input,['type','period','question','watch']);
  const question=choice(input.question,'leader','payment_count','coincidence');
  const value={type:'question' as const,period:choice(period,'week','month'),question};
  if(watch===undefined)return value;
  if(question!=='leader')invalidPreference();
  if(typeof watch!=='string'||!/^[0-9a-f]{48}$/.test(watch))invalidPreference();
  return {...value,watch};
}

export function pulseValue(input:unknown):PulseValue {
  if(!record(input)) invalidPreference();
  const {type}=input;
  switch(type){
    case 'summary': {
      const {frequency}=fields(input,['type','frequency']);
      return {type,frequency:choice(frequency,'weekly','monthly')};
    }
    case 'trend': case 'skip_deals':
      return {type,topic:choice(fields(input,['type','topic']).topic,'groceries','restaurants','cafes','travel')};
    case 'question':return questionValue(input);
    case 'note':return {type,text:noteText(fields(input,['type','text']).text)};
    case 'discoveries':return {type,mode:choice(fields(input,['type','mode']).mode,'question','fact','fewer','off')};
    default:return invalidPreference();
  }
}
export function pulseProvider(value:unknown){return choice(value,'openai','anthropic','deepseek','azure');}
function sharing(input:unknown):PulseSharing{
  const value=fields(input,['provider','configurationRevision','merchantSummary','transactionDetails']);
  const provider=pulseProvider(value.provider);
  return {provider,configurationRevision:identifier(value.configurationRevision),
    merchantSummary:flag(value.merchantSummary),transactionDetails:flag(value.transactionDetails)};
}
function memoryInput(input:Record<string,unknown>):PulseMemoryInput{
  const {origin,itemId}=input;
  if(origin!=='explicit' && origin!=='approved') invalidPreference();
  return {origin,value:pulseValue(input.value),expiresAt:integer(input.expiresAt),
    ...(itemId===undefined?{}:{itemId:identifier(itemId)})};
}
function edit(input:Record<string,unknown>):PulsePreference{
  const keys=Object.keys(input).filter(key=>!['kind','expectedRevision','expectedGeneration'].includes(key));
  if(keys.length!==1) invalidPreference();
  switch(keys[0]){
    case 'defaultScreen':return {defaultScreen:screen(input.defaultScreen)};
    case 'learningPaused':return {learningPaused:flag(input.learningPaused)};
    case 'remindersDisabled':return {remindersDisabled:flag(input.remindersDisabled)};
    case 'sharing':return {sharing:sharing(input.sharing)};
    case 'remember':return {remember:memoryInput(fields(input.remember,['value','origin','expiresAt','itemId']))};
    case 'useItem':return {useItem:identifier(input.useItem)};
    default:return invalidPreference();
  }
}

export function preferenceChange(input:unknown):PulseEdit|PulseForget{
  if(!record(input)) invalidPreference();
  const expectedRevision=integer(input.expectedRevision);
  // The original chart and single Forget clients sent only the monotonic profile revision.
  if(input.kind==='edit'){
    const patch=edit(input);
    if('defaultScreen' in patch && input.expectedGeneration===undefined) return {kind:'edit',expectedRevision,...patch};
    return {kind:'edit',expectedRevision,expectedGeneration:integer(input.expectedGeneration,0),...patch};
  }
  if(input.kind!=='forget') invalidPreference();
  if(input.clearAll===true){
    fields(input,['kind','expectedRevision','expectedGeneration','clearAll']);
    return {kind:'forget',expectedRevision,expectedGeneration:integer(input.expectedGeneration,0),clearAll:true};
  }
  fields(input,['kind','expectedRevision','expectedGeneration','itemId']);
  const expectedGeneration=input.expectedGeneration;
  return {kind:'forget',expectedRevision,itemId:identifier(input.itemId),
    ...(expectedGeneration===undefined?{}:{expectedGeneration:integer(expectedGeneration,0)})};
}
export function memoryRecord(value:unknown):PulseMemory{
  const input=fields(value,['itemId','value','origin','createdAt','lastUsedAt','expiresAt','revision']);
  const createdAt=integer(input.createdAt);
  const lastUsedAt=input.lastUsedAt===null?null:integer(input.lastUsedAt,createdAt);
  return {...memoryInput(input),itemId:identifier(input.itemId),createdAt,lastUsedAt,revision:integer(input.revision)};
}
export function pulseSettings(value:unknown):PulseSettings{
  const data=fields(value,['userId','ledgerId','revision','forgetGeneration','defaultScreen','learningPaused','remindersDisabled','sharing','memory']);
  if(!Array.isArray(data.sharing)||data.sharing.length>4) invalidPreference();
  if(!Array.isArray(data.memory)||data.memory.length>64) invalidPreference();
  return {userId:scopeId(data.userId),ledgerId:scopeId(data.ledgerId),revision:integer(data.revision),forgetGeneration:integer(data.forgetGeneration,0),
    defaultScreen:screen(data.defaultScreen),learningPaused:flag(data.learningPaused),remindersDisabled:flag(data.remindersDisabled),
    sharing:data.sharing.map(sharing),memory:data.memory.map(memoryRecord)};
}
