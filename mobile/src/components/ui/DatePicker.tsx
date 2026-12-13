import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,TextInput,View,type StyleProp,type ViewStyle} from 'react-native';
import {validDateRange} from '../../../../src/domain/reporting';
import {useAccessibilityReturnFocus,type FocusTarget} from '../../features/finance/accessibilityFocus';
import {DetailModal} from './DetailModal';
import {palette} from './palette';

type Theme={dark:boolean};
const firstDate=new Date('0001-01-01T00:00:00Z');
const lastMonth=new Date('9999-12-01T00:00:00Z');
function useCalendarFormats() {
  const {language}=useMobileLanguage();
  return React.useMemo(()=>{
    const dateFormat=new Intl.DateTimeFormat(language,{dateStyle:'long',timeZone:'UTC'});
    const weekdayFormat=new Intl.DateTimeFormat(language,{weekday:'short',timeZone:'UTC'});
    const monthFormat=new Intl.DateTimeFormat(language,{month:'long',timeZone:'UTC'});
    const monthYearFormat=new Intl.DateTimeFormat(language,{month:'long',year:'numeric',timeZone:'UTC'});
    const weekdayNames=Array.from({length:7},(_,day)=>weekdayFormat.format(new Date(Date.UTC(2023,0,1+day))));
    const monthNames=Array.from({length:12},(_,month)=>monthFormat.format(new Date(Date.UTC(2000,month,1))));
    return {dateFormat,weekdayFormat,monthYearFormat,weekdayNames,monthNames};
  },[language]);
}
function parseDate(value:string) {
  return validDateRange(value,value)?new Date(`${value}T00:00:00Z`):null;
}
function startOfMonth(date:Date,{year=date.getUTCFullYear(),month=date.getUTCMonth()}:{year?:number;month?:number}={}) {
  const result=new Date(date);
  result.setUTCFullYear(year,month,1);
  return result;
}
function atLeast(date:Date,minimum:Date) {
  return date<minimum?minimum:date;
}
function localToday() {
  const now=new Date();
  const date=new Date(0);
  date.setUTCFullYear(now.getFullYear(),now.getMonth(),now.getDate());
  return date;
}
type ButtonProps=Theme&{label:string;text?:string;accessibilityValue?:{text:string};onPress():void;disabled?:boolean;selected?:boolean;style?:StyleProp<ViewStyle>;primary?:boolean;today?:boolean;expanded?:boolean;buttonRef?:FocusTarget};
function CalendarButton({dark,label,text,accessibilityValue,onPress,disabled=false,selected,style,primary,today,expanded,buttonRef}:ButtonProps) {
  const {t:translateUi}=useMobileLanguage();

  const colors=palette(dark);
  const role=selected===undefined?'button':'radio';
  const backgroundColor=primary?colors.accent:selected?colors.selected:colors.surface;
  return <Pressable ref={buttonRef} accessibilityRole={role} accessibilityLabel={label} accessibilityHint={today?translateUi("Today"):undefined} accessibilityValue={accessibilityValue} accessibilityState={{checked:selected,disabled,expanded}}
    disabled={disabled} onPress={onPress} android_ripple={{color:colors.ripple}}
    style={[styles.button,{backgroundColor,borderColor:today?colors.accent:'transparent',opacity:disabled?0.48:1},style]}>
    <Text style={[styles.controlText,{color:primary?colors.onAccent:colors.accent}]}>{text??label}</Text>
  </Pressable>;
}
type ChoiceProps=Theme&{month:Date;minimum:Date;selected:Date|null;choose(date:Date):void};
function MonthChoices({dark,month,minimum,selected,choose}:ChoiceProps) {
  const {monthNames,monthYearFormat}=useCalendarFormats();
  const selectedMonth=selected===null?null:startOfMonth(selected);
  return <View accessibilityRole="radiogroup" style={styles.monthChoices}>{monthNames.map((name,index)=>{
    const date=startOfMonth(month,{month:index});
    return <CalendarButton key={date.getTime()} dark={dark} label={monthYearFormat.format(date)} text={name} style={styles.monthChoice}
      selected={date.getTime()===selectedMonth?.getTime()} disabled={date<minimum} onPress={()=>choose(date)}/>;
  })}</View>;
}
function DayChoices({dark,month,minimum,selected,choose}:ChoiceProps) {
  const {weekdayNames,weekdayFormat,dateFormat}=useCalendarFormats();
  const [width,setWidth]=useState(344);
  const cellWidth=Math.floor(width/7),calendar=cellWidth>=44;
  const today=localToday().getTime(),colors=palette(dark);
  const dayStyle:ViewStyle=calendar?{width:cellWidth,minWidth:cellWidth}:{width:'100%'};
  const last=new Date(month);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return <View accessibilityRole="radiogroup" onLayout={event=>setWidth(event.nativeEvent.layout.width)} style={styles.dayChoices}>
    {calendar?<>
      {weekdayNames.map(day=><Text key={day} style={[styles.weekday,{color:colors.muted,width:cellWidth}]}>{day}</Text>)}
      {Array.from({length:month.getUTCDay()},(_,index)=><View key={index} style={{width:cellWidth}}/>)}
    </>:null}
    {Array.from({length:last.getUTCDate()},(_,index)=>{
      const day=index+1,date=new Date(month);
      const timestamp=date.setUTCDate(day);
      return <CalendarButton key={timestamp} dark={dark} label={dateFormat.format(date)} text={calendar?String(day):`${weekdayFormat.format(date)} ${day}`}
        style={[styles.day,dayStyle]} today={timestamp===today} selected={timestamp===selected?.getTime()} disabled={date<minimum} onPress={()=>choose(date)}/>;
    })}
  </View>;
}
function YearChoice({dark,year,firstYear,onChoose}:Theme&{year:number;firstYear:number;onChoose(year:number):void}) {
  const {t:translateUi}=useMobileLanguage();

  const [value,setValue]=useState(String(year));
  const colors=palette(dark),target=Number(value);
  const valid=/^\d{1,4}$/.test(value)&&target>=firstYear;
  const choose=()=>{if(valid)onChoose(target);};
  return <View style={styles.yearChoice}>
    <Text style={[styles.fieldLabel,{color:colors.text}]}>{translateUi("Year")}</Text>
    <TextInput accessibilityLabel={translateUi("Calendar year")} value={value} onChangeText={setValue} onSubmitEditing={choose}
      keyboardType="number-pad" returnKeyType="done" maxLength={4} selectTextOnFocus autoFocus selectionColor={colors.accent}
      style={[styles.input,{color:colors.text,borderColor:colors.inputBorder,backgroundColor:colors.surface}]}/>
    <CalendarButton dark={dark} label={translateUi("Go to year")} disabled={!valid} onPress={choose} primary/>
  </View>;
}
const calendarSteps={
  month:{months:1,position:(date:Date)=>date.getTime()},
  year:{months:12,position:(date:Date)=>date.getUTCFullYear()},
};
function CalendarNavigation({dark,month,minimum,showMonths,onMonth,onChooseMonth,onChooseYear}:Theme&{month:Date;minimum:Date;showMonths:boolean;onMonth(month:Date):void;onChooseMonth():void;onChooseYear():void}) {
  const {t:translateUi}=useMobileLanguage();

  const {monthNames}=useCalendarFormats();
  const unit=translateUi(showMonths?"Year":"Month").toLowerCase();
  const {months,position}=calendarSteps[showMonths?'year':'month'];
  const index=month.getUTCMonth();
  const displayedMonth=monthNames[index],displayedYear=String(month.getUTCFullYear());
  const previous=startOfMonth(month,{month:index-months});
  const next=startOfMonth(month,{month:index+months});
  return <View style={styles.navigation}>
    <CalendarButton dark={dark} label={translateUi("Previous {value1}", {value1: unit})} text="‹" disabled={position(month)<=position(minimum)}
      onPress={()=>onMonth(atLeast(previous,minimum))}/>
    <View style={styles.periodControls}>
      {!showMonths?<CalendarButton dark={dark} label={translateUi("Choose month")} text={displayedMonth} accessibilityValue={{text:displayedMonth}} onPress={onChooseMonth}/>:null}
      <CalendarButton dark={dark} label={translateUi("Choose year")} text={displayedYear} accessibilityValue={{text:displayedYear}} onPress={onChooseYear}/>
    </View>
    <CalendarButton dark={dark} label={translateUi("Next {value1}", {value1: unit})} text="›" disabled={position(month)>=position(lastMonth)} onPress={()=>onMonth(next)}/>
  </View>;
}

type PickerProps=Theme&{title:string;value:string;minimum?:string;monthOnly?:boolean;onChoose(value:string):void;onClose():void};
export function DatePicker({dark,title,value,minimum='',monthOnly=false,onChoose,onClose}:PickerProps) {
  const first=parseDate(minimum)??firstDate,firstMonth=startOfMonth(first);
  const selected=parseDate(monthOnly?`${value}-01`:value);
  const home=monthOnly?'months':'days';
  const [month,setMonth]=useState(()=>atLeast(startOfMonth(selected??localToday()),firstMonth));
  const [pane,setPane]=useState<'days'|'months'>(home);
  const [choosingYear,setChoosingYear]=useState(false);
  const choose=(date:Date)=>{onChoose(date.toISOString().slice(0,monthOnly?7:10));onClose();};
  const browse=(target:Date)=>{setMonth(target);setPane(home);};
  const chooseYear=(year:number)=>{
    const target=startOfMonth(month,{year});
    setMonth(atLeast(target,firstMonth));
    setChoosingYear(false);
  };
  const close=()=>{
    if(choosingYear)setChoosingYear(false);
    else if(pane!==home)setPane(home);
    else onClose();
  };
  return <DetailModal dark={dark} title={title} onClose={close} sheet dismissOutside compactClose contentPadding={6}>
    {choosingYear?<YearChoice dark={dark} year={month.getUTCFullYear()} firstYear={first.getUTCFullYear()} onChoose={chooseYear}/>:<>
      <CalendarNavigation dark={dark} month={month} minimum={firstMonth} showMonths={pane==='months'}
        onMonth={setMonth} onChooseMonth={()=>setPane('months')} onChooseYear={()=>setChoosingYear(true)}/>
      {pane==='months'?<MonthChoices dark={dark} month={month} minimum={firstMonth} selected={selected} choose={monthOnly?choose:browse}/>:
        <DayChoices dark={dark} month={month} minimum={first} selected={selected} choose={choose}/>}
    </>}
  </DetailModal>;
}

type FieldProps=Theme&{label:string;title?:string;value:string;minimum?:string;monthOnly?:boolean;disabled?:boolean;error?:string;validate?:boolean;onChange(value:string):void};
function typedDateError({value,validate,blurred}:Pick<FieldProps,'value'|'validate'>&{blurred:boolean}) {
  if(!validate||!value)return '';
  if(!blurred&&value.length<10)return '';
  return parseDate(value)?'':'Enter a valid date as YYYY-MM-DD.';
}

export function DateField({dark,label,title,value,minimum,monthOnly,disabled,error,validate,onChange}:FieldProps) {
  const {t:translateUi}=useMobileLanguage();

  const [open,setOpen]=useState(false),[blurred,setBlurred]=useState(false);
  const colors=palette(dark),{remember}=useAccessibilityReturnFocus(open);
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const pickerTitle=title??translateUi('Choose {value1}',{value1:label.replace(/\s*[(（](?:optional )?YYYY-MM-DD[)）]$/,'')});
  const validation=typedDateError({value,validate,blurred});
  const message=error??(validation?translateUi(validation):'');
  return <View style={styles.field}>
    <Text style={[styles.fieldLabel,{color:colors.text}]}>{label}</Text>
    <View style={styles.fieldRow}>
      <TextInput accessibilityLabel={label} accessibilityHint={message||undefined} editable={!disabled} value={value} onChangeText={onChange}
        onBlur={()=>setBlurred(true)} autoCapitalize="none" autoCorrect={false}
        placeholder={monthOnly?'YYYY-MM':'YYYY-MM-DD'} placeholderTextColor={colors.muted} selectionColor={colors.accent}
        style={[styles.input,styles.dateInput,{color:colors.text,borderColor:message?colors.error:colors.inputBorder,backgroundColor:colors.surface}]}/>
      <CalendarButton dark={dark} label={pickerTitle} text={translateUi("Calendar")} expanded={open} disabled={disabled} buttonRef={trigger} onPress={()=>{remember(trigger);setOpen(true);}}
        style={{borderColor:colors.inputBorder}}/>
    </View>
    {message?<Text accessibilityLiveRegion="polite" style={[styles.fieldLabel,{color:colors.error}]}>{message}</Text>:null}
    {open?<DatePicker dark={dark} title={pickerTitle} value={value} monthOnly={monthOnly} minimum={minimum} onChoose={onChange} onClose={()=>setOpen(false)}/>:null}
  </View>;
}

const styles=StyleSheet.create({
  field:{gap:4},
  fieldLabel:{fontFamily:'DMSans',fontSize:16,lineHeight:23},
  fieldRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},
  input:{minHeight:48,borderWidth:1,borderRadius:10,paddingHorizontal:12,paddingVertical:8,fontFamily:'DMSans',fontSize:16},
  dateInput:{flexGrow:1,flexBasis:150},
  button:{minHeight:48,minWidth:48,borderWidth:1,borderRadius:8,alignItems:'center',justifyContent:'center',paddingHorizontal:10,paddingVertical:6},
  controlText:{fontFamily:'DMSans',fontSize:15,lineHeight:21,fontWeight:'600',textAlign:'center'},
  navigation:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:8},
  periodControls:{flex:1,flexDirection:'row',flexWrap:'wrap',justifyContent:'center'},
  weekday:{fontFamily:'DMSans',fontSize:12,textAlign:'center',paddingBottom:5},
  dayChoices:{flexDirection:'row',flexWrap:'wrap'},
  day:{paddingHorizontal:0},
  monthChoices:{flexDirection:'row',flexWrap:'wrap',paddingHorizontal:8,gap:6},
  monthChoice:{flexGrow:1,flexBasis:90},
  yearChoice:{paddingHorizontal:12,gap:8},
});
