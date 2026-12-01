import React from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {analysisPeriodLabel,spendingComparisonText} from '../../../../shared/spending-comparison';
import type {AnalysisReportData} from '../../../../shared/analysis-report';
import {analysisBlocks,observationParts,type AnalysisBlock} from '../../../../shared/analysis-format';

const themes={
  dark:{ink:'#EEF1E8',muted:'#B1BDB5',rule:'#43534B',surface:'#1D2925',up:'#F6BE93',down:'#9DDBC3'},
  light:{ink:'#18201F',muted:'#4F5C56',rule:'#D2CCC0',surface:'#FBF9F4',up:'#854422',down:'#1B6B5B'},
};
type Theme = typeof themes.light;
type Spending = ReturnType<typeof spendingComparisonText>[number];
type AnalysisPeriod=AnalysisReportData & {from:string;to:string};

function PeriodAmount({label,amount,theme}:{label:string;amount:string;theme:Theme}) {
  return <View style={styles.periodAmount}>
    <Text style={[styles.caption,{color:theme.muted}]}>{label}</Text>
    <Text style={[styles.amount,{color:theme.ink}]}>{amount}</Text>
  </View>;
}

function CategoryChange({row,theme}:{row:Spending['changes'][number];theme:Theme}) {
  return <View style={[styles.comparisonRow,{borderTopColor:theme.rule}]}>
    <View style={styles.rowText}>
      <Text style={[styles.label,{color:theme.ink}]}>{row.category}</Text>
      <Text style={[styles.caption,styles.numeric,{color:theme.muted}]}>{row.amounts}</Text>
    </View>
    <View style={styles.change}>
      <Text style={[styles.label,styles.numeric,{color:row.rising?theme.up:theme.down}]}>{row.change}</Text>
      <Text style={[styles.caption,styles.numeric,{color:theme.muted}]}>{row.difference}</Text>
    </View>
  </View>;
}

function CurrencySpending({line,theme}:{line:Spending;theme:Theme}) {
  return <View style={[styles.currency,{borderColor:theme.rule,backgroundColor:theme.surface}]}>
    <Text accessibilityRole="header" style={[styles.label,{color:theme.ink}]}>{line.currency} spending</Text>
    <View style={styles.periodTotals}>
      <PeriodAmount label="This period" amount={line.current} theme={theme}/>
      {line.previous===null
        ? <Text style={[styles.caption,styles.noBaseline,{color:theme.muted}]}>No spending recorded last period</Text>
        : <PeriodAmount label="Previous period" amount={line.previous} theme={theme}/>}
    </View>
    {line.changes.map(row=><CategoryChange key={row.category} row={row} theme={theme}/>)}
  </View>;
}

export function SpendingChanges({dark,preview}:{dark:boolean;preview:AnalysisPeriod|null}) {
  if(!preview?.comparison) return null;
  const {comparison,from,to}=preview;
  const theme=dark?themes.dark:themes.light;
  const summaries=spendingComparisonText(comparison);
  return <View style={styles.report}>
    <View style={styles.reportHeading}>
      <Text accessibilityRole="header" style={[styles.title,{color:theme.ink}]}>Spending changes</Text>
      <Text style={[styles.caption,{color:theme.muted}]}>{analysisPeriodLabel(from,to)} vs {analysisPeriodLabel(comparison.from,comparison.to)}</Text>
    </View>
    {summaries.length===0 && <Text style={[styles.caption,{color:theme.muted}]}>No confirmed spending in these periods.</Text>}
    {summaries.map(line=><CurrencySpending key={line.currency} line={line} theme={theme}/>)}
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
  const theme=dark?themes.dark:themes.light;
  return <View accessibilityLiveRegion="polite" style={[styles.section,{borderTopColor:theme.rule}]}>
    <Text accessibilityRole="header" style={[styles.title,{color:theme.ink}]}>AI observations</Text>
    <View style={styles.observations}>
      {analysisBlocks(answer).map((block,index)=><Observation key={index} block={block} color={theme.ink}/>)}
    </View>
    <Text style={[styles.caption,{color:theme.muted}]}>These observations are advisory.</Text>
  </View>;
}

const styles=StyleSheet.create({
  report:{gap:10},
  reportHeading:{gap:3,marginBottom:2},
  title:{fontFamily:'DMSans',fontSize:20,lineHeight:26,fontWeight:'700'},
  caption:{fontFamily:'DMSans',fontSize:13,lineHeight:19},
  label:{fontFamily:'DMSans',fontSize:15,lineHeight:21,fontWeight:'700',flexShrink:1},
  amount:{fontFamily:'DMSans',fontSize:20,lineHeight:27,fontWeight:'600',fontVariant:['tabular-nums']},
  numeric:{fontVariant:['tabular-nums']},
  currency:{paddingHorizontal:14,paddingVertical:12,borderRadius:12,borderWidth:1,gap:8},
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
