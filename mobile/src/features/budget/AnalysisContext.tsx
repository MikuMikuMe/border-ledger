import {useMobileLanguage} from '../../i18n/mobile-language';
import React from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {analysisFxNotes,hasExcludedConversion} from '../../../../shared/analysis-currency';
import {merchantHighlightRows} from '../../../../shared/merchant-patterns';
import {Copy} from '../finance/FinanceViews';
import type {AnalysisReportData} from '../../../../shared/analysis-report';

function FxNote({dark,preview}:{dark:boolean;preview:AnalysisReportData}) {
  const {t:translateUi}=useMobileLanguage();

  const notes=analysisFxNotes(preview.fx,preview.reportingCurrency);
  const excluded=hasExcludedConversion([...(preview.fx?.current??[]),...(preview.fx?.previous??[])]);
  if(!notes.length)return null;
  const style=[styles.caption,{color:palette(dark).muted}];
  return <View style={{gap:4}}>
    {notes.map(note=><Text key={note} style={style}>{note}</Text>)}
    {excluded&&preview.comparison?<Text style={style}>{translateUi("Category changes need complete rates for both periods.")}</Text>:null}
  </View>;
}

export function AnalysisContext({dark,preview}:{dark:boolean;preview:AnalysisReportData|null}) {
  const {t:translateUi}=useMobileLanguage();

  if(!preview)return null;
  const muted={color:palette(dark).muted};
  const ink={color:palette(dark).text};
  return <>
    <FxNote dark={dark} preview={preview}/>
    {preview.merchants?.length?<View style={{gap:10}}>
      <Copy dark={dark} heading>{translateUi("Where you spent")}</Copy>
      {preview.merchants.map(group=><View key={group.currency} style={{gap:8}}>
        <Text accessibilityRole="header" style={[styles.title,ink]}>{translateUi("Merchants ·")} {group.currency}</Text>
        {merchantHighlightRows(group).map(row=><View key={JSON.stringify([row.label,row.name])} style={[styles.row,{borderTopColor:palette(dark).border}]}>
          <View style={styles.merchantLine}>
            <Text style={[styles.title,styles.merchant,ink]}>{row.name}</Text>
            <View style={styles.amount}>
              <Text style={[styles.title,ink]}>{row.value}</Text>
              <Text style={[styles.caption,muted]}>{row.context}</Text>
            </View>
          </View>
          {row.label?<Text style={[styles.caption,muted]}>{row.label}</Text>:null}
        </View>)}
      </View>)}
    </View>:null}
  </>;
}

const styles=StyleSheet.create({
  caption:{fontFamily:'DMSans',fontSize:13,lineHeight:19},
  title:{fontFamily:'DMSans',fontSize:15,lineHeight:21,fontWeight:'700'},
  row:{gap:2,paddingTop:8,borderTopWidth:StyleSheet.hairlineWidth},
  merchantLine:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8},
  merchant:{flexShrink:1},
  amount:{alignItems:'flex-end',flexShrink:1,marginLeft:'auto'},
});
