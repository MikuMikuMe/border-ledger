import {useMobileLanguage} from '../../i18n/mobile-language';
import React from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {analysisPeriodLabel,spendingComparisonText} from '../../../../shared/spending-comparison';
import type {AnalysisReportData} from '../../../../shared/analysis-report';
import {analysisBlocks,observationParts,type AnalysisBlock} from '../../../../shared/analysis-format';

type Theme = ReturnType<typeof palette>;
type Spending = ReturnType<typeof spendingComparisonText>[number];
type AnalysisPeriod=AnalysisReportData & {from:string;to:string};

function PeriodAmount({label,amount,theme}:{label:string;amount:string;theme:Theme}) {
  return <View style={styles.periodAmount}>
    <Text style={[styles.caption,{color:theme.muted}]}>{label}</Text>
    <Text style={[styles.amount,{color:theme.text}]}>{amount}</Text>
  </View>;
}

type CategoryLink={onCategory?:(category:string)=>void};
function CategoryChange({row,theme,onCategory}:CategoryLink & {row:Spending['changes'][number];theme:Theme}) {
  const {t}=useMobileLanguage();
  const details=<View style={[styles.comparisonRow,{borderTopColor:theme.border}]}>
    <View style={styles.rowText}>
      <Text style={[styles.label,{color:theme.text}]}>{row.category}</Text>
      <Text style={[styles.caption,styles.numeric,{color:theme.muted}]}>{row.amounts}</Text>
    </View>
    <View style={styles.change}>
      <Text style={[styles.label,styles.numeric,{color:theme.text}]}>{row.change}</Text>
      <Text style={[styles.caption,styles.numeric,{color:theme.muted}]}>{row.difference}</Text>
    </View>
  </View>;
  return onCategory?<Pressable accessibilityRole="button" accessibilityLabel={t("View category activity: {category}",{category:row.category})}
    accessibilityHint={row.amounts} onPress={()=>onCategory(row.category)} style={{minHeight:48}}>{details}
    <Text style={[styles.caption,{color:theme.accent}]}>{t("View category activity")}</Text>
  </Pressable>:details;
}

function CurrencySpending({line,theme,onCategory}:CategoryLink & {line:Spending;theme:Theme}) {
  const {t:translateUi}=useMobileLanguage();

  return <View style={styles.currency}>
    <Text accessibilityRole="header" style={[styles.label,{color:theme.text}]}>{line.currency} {translateUi("spending")}</Text>
    <View style={styles.periodTotals}>
      <PeriodAmount label={translateUi("This period")} amount={line.current} theme={theme}/>
      {line.previous===null
        ? <Text style={[styles.caption,styles.noBaseline,{color:theme.muted}]}>{translateUi("No spending recorded last period")}</Text>
        : <PeriodAmount label={translateUi("Previous period")} amount={line.previous} theme={theme}/>}
    </View>
    {line.changes.map(row=><CategoryChange key={row.category} row={row} theme={theme} onCategory={onCategory}/>)}
  </View>;
}

export function SpendingChanges({dark,preview,onCategory}:CategoryLink & {dark:boolean;preview:AnalysisPeriod|null}) {
  const {t:translateUi,language}=useMobileLanguage();

  if(!preview?.comparison) return null;
  const {comparison,from,to}=preview;
  const theme=palette(dark);
  const summaries=spendingComparisonText(comparison,language);
  return <View style={styles.report}>
    <View style={styles.reportHeading}>
      <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>{translateUi("Spending changes")}</Text>
      <Text style={[styles.caption,{color:theme.muted}]}>{analysisPeriodLabel(from,to,language)} {translateUi("vs")} {analysisPeriodLabel(comparison.from,comparison.to,language)}</Text>
    </View>
    {summaries.length===0 && <Text style={[styles.caption,{color:theme.muted}]}>{translateUi("No confirmed spending in these periods.")}</Text>}
    {summaries.map(line=><CurrencySpending key={line.currency} line={line} theme={theme} onCategory={onCategory}/>)}
  </View>;
}

function Observation({block,color}:{block:AnalysisBlock;color:string}) {
  if(block.kind==='heading') return <Text accessibilityRole="header" style={[styles.subheading,{color}]}>{block.text}</Text>;
  return <View style={styles.observation}>
    {block.kind==='bullet' && <Text importantForAccessibility="no" style={[styles.bullet,{color}]}>•</Text>}
    <Text style={[styles.body,{color}]}>{observationParts(block).map((part,index)=>part.bold
      ? <Text key={index} style={styles.strong}>{part.text}</Text> : part.text)}</Text>
  </View>;
}

export function AnalysisResult({dark,answer}:{dark:boolean;answer:string}) {
  const {t:translateUi}=useMobileLanguage();

  const theme=palette(dark);
  return <View accessibilityLiveRegion="polite" style={[styles.section,{borderTopColor:theme.border}]}>
    <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>{translateUi("AI observations")}</Text>
    <View style={styles.observations}>
      {analysisBlocks(answer).map((block,index)=><Observation key={index} block={block} color={theme.text}/>)}
    </View>
    <Text style={[styles.caption,{color:theme.muted}]}>{translateUi("These observations are advisory.")}</Text>
  </View>;
}

const styles=StyleSheet.create({
  report:{gap:10},
  reportHeading:{gap:3,marginBottom:2},
  title:{fontFamily:'Newsreader',fontSize:24,lineHeight:30},
  caption:{fontFamily:'DMSans',fontSize:13,lineHeight:19},
  label:{fontFamily:'DMSans',fontSize:15,lineHeight:21,fontWeight:'700',flexShrink:1},
  amount:{fontFamily:'DMSans',fontSize:20,lineHeight:27,fontWeight:'600',fontVariant:['tabular-nums']},
  numeric:{fontVariant:['tabular-nums']},
  currency:{paddingVertical:8,gap:8},
  periodTotals:{flexDirection:'row',flexWrap:'wrap',gap:8},
  periodAmount:{minWidth:'45%',gap:1,flexShrink:1},
  noBaseline:{alignSelf:'flex-end',flexShrink:1,paddingBottom:3},
  comparisonRow:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'baseline',gap:6,paddingTop:8,borderTopWidth:StyleSheet.hairlineWidth},
  rowText:{gap:2,flexShrink:1},
  change:{alignItems:'flex-end',gap:2,flexShrink:1,marginLeft:'auto'},
  section:{gap:12,borderTopWidth:StyleSheet.hairlineWidth,paddingTop:16},
  subheading:{fontFamily:'DMSans',fontSize:16,lineHeight:23,fontWeight:'700',marginTop:8},
  observations:{gap:7},
  observation:{flexDirection:'row',alignItems:'baseline',gap:8},
  bullet:{fontFamily:'DMSans',fontSize:15,lineHeight:23},
  body:{fontFamily:'DMSans',fontSize:15,lineHeight:24,flex:1},
  strong:{fontWeight:'700'},
});
