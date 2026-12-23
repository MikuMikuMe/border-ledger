import React,{useEffect,useState} from 'react';
import {Text,View} from 'react-native';
import {guideCopy} from '../../../../shared/budget-guidance-copy';
import {readGuide,type Guide,type GuideSource} from '../../../../shared/budget-guidance';
import {canAsk,categoryProgress,type BudgetContext} from '../../../../shared/budget-pulse';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {Action,Copy} from '../finance/FinanceViews';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';

type Props={dark:boolean;context:BudgetContext;row:Parameters<typeof categoryProgress>[0];source:GuideSource};

function NarrativeText({dark,text,accent}:{dark:boolean;text:string;accent?:string}){
  const p=palette(dark);
  if(!accent)return <Copy dark={dark}>{text}</Copy>;
  // Mirror web BudgetGuide accents: split on the exact amount substring, never reformat it.
  return <Text style={{...pulseText.body,color:p.text}}>{text.split(accent).map((piece,i)=><React.Fragment key={i}>{i>0&&<Text style={{color:p.accent}}>{accent}</Text>}{piece}</React.Fragment>)}</Text>;
}

function Numbers({dark,context,row,source}:Props){
  const copy=guideCopy(useMobileLanguage().language);
  const [selected,choose]=useState<string>(),[guide,setGuide]=useState<Guide|null>();
  const [factsOpen,showFacts]=useState(false);
  useEffect(()=>{
    let active=true;
    setGuide(undefined);
    void readGuide(context,row,source,selected).catch(()=>null).then(value=>{if(active)setGuide(value);});
    return ()=>{active=false;};
  },[context.view,context.period,row,selected]);
  if(guide===null)return <Copy dark={dark} error>{copy.text('changed')}</Copy>;
  if(!guide)return <Copy dark={dark} muted>{copy.text('checking')}</Copy>;
  const {choices,scenario,currency}=guide;
  const narrative=copy.narrative(guide,row.category,categoryProgress(row).spent);
  const p=palette(dark);
  return <View style={{gap:12}}>
    {narrative&&<>
      <Text accessibilityRole="header" style={{...pulseText.section,color:p.text}}>{narrative.question}</Text>
      <View accessible style={{gap:4}}>
        {narrative.parts.map((part,i)=><NarrativeText key={i} dark={dark} text={part.text} accent={part.accent}/>)}
      </View>
      {narrative.uncertainty.length>0&&<Copy dark={dark} muted>{narrative.uncertainty.join(' ')}</Copy>}
    </>}
    <Action dark={dark} variant="disclosure" label={copy.text('factsSummary')} expanded={factsOpen} onPress={()=>showFacts(!factsOpen)}/>
    {factsOpen&&<View style={{gap:4}}>{copy.facts(guide).map((line,i)=><Copy key={i} dark={dark} muted>{line}</Copy>)}</View>}
    {choices.length>0&&<Copy dark={dark} heading>{copy.text('what')}</Copy>}
    {scenario?<View accessibilityLiveRegion="polite" style={{gap:8}}>
      <Copy dark={dark}>{copy.option(scenario.chosen,currency)}</Copy>
      <Copy dark={dark} heading>{copy.text('left')} · {copy.money(scenario.after,currency)}</Copy>
      <Copy dark={dark} muted>{copy.text('unchanged')}</Copy>
      <Action dark={dark} label={copy.text('discard')} onPress={()=>choose(undefined)}/>
    </View>:choices.map(item=><Action key={item.key} dark={dark} variant="disclosure" label={copy.option(item,currency)} onPress={()=>choose(item.key)}/>)}
    <View style={{gap:4}}>{copy.history(guide).map((line,i)=><Copy key={i} dark={dark} muted>{line}</Copy>)}</View>
  </View>;
}

export function BudgetGuide(props:Props&{busy:boolean}){
  const {dark,context,row}=props;
  const {text}=guideCopy(useMobileLanguage().language);
  const [expanded,show]=useState(false);
  const progress=categoryProgress(row);
  if(props.busy||!canAsk(context))return null;
  if(context.view.summary.month!==context.view.currentMonth)return null;
  if(progress.remaining===null)return <Copy dark={dark} muted>{text('fx')}</Copy>;
  if(!progress.planned||progress.planned<0)return <Copy dark={dark} muted>{text('goal')}</Copy>;
  return <>
    <Action dark={dark} variant="disclosure" label={text('check')} expanded={expanded} onPress={()=>show(!expanded)}/>
    {expanded&&<Numbers {...props}/>}
  </>;
}
