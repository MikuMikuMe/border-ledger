import React,{useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,TextInput,View,type StyleProp,type ViewStyle} from 'react-native';
import {validDateRange} from '../../../../src/domain/reporting';
import {useAccessibilityReturnFocus,type FocusTarget} from '../../features/finance/accessibilityFocus';
import {DetailModal} from './DetailModal';
import {palette} from './palette';

type Theme={dark:boolean};
const firstDate='0001-01-01';
const lastMonth='9999-12';
const weekdayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const dateFormat=new Intl.DateTimeFormat('en',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
const weekdayFormat=new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'});
const monthFormat=new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'});
const monthNames=Array.from({length:12},(_,i)=>monthFormat.format(new Date(Date.UTC(2000,i,1))));
const isDate=(value:string)=>validDateRange(value,value);
const monthDate=(month:string)=>new Date(`${month}-01T00:00:00Z`);
const monthYear=(month:string)=>Number(month.slice(0,4));
const monthIndex=(month:string)=>Number(month.slice(5))-1;

function isoMonth(year:number,index:number) {
  return `${String(year).padStart(4,'0')}-${String(index+1).padStart(2,'0')}`;
}
function localToday() {
  const date=new Date();
  return `${isoMonth(date.getFullYear(),date.getMonth())}-${String(date.getDate()).padStart(2,'0')}`;
}
function startingMonth(value:string,minimum:string,monthOnly:boolean) {
  const date=monthOnly?`${value}-01`:value;
  const selected=isDate(date)?date:localToday();
  return (selected<minimum?minimum:selected).slice(0,7);
}
function shiftMonth(month:string,amount:number) {
  const next=monthDate(month);
  next.setUTCMonth(next.getUTCMonth()+amount);
  return isoMonth(next.getUTCFullYear(),next.getUTCMonth());
}
type ButtonProps=Theme&{label:string;text?:string;accessibilityValue?:{text:string};onPress():void;disabled?:boolean;selected?:boolean;style?:StyleProp<ViewStyle>;primary?:boolean;today?:boolean;expanded?:boolean;buttonRef?:FocusTarget};
function CalendarButton({dark,label,text,accessibilityValue,onPress,disabled=false,selected,style,primary,today,expanded,buttonRef}:ButtonProps) {
  const colors=palette(dark);
  const role=selected===undefined?'button':'radio';
  const backgroundColor=primary?colors.accent:selected?colors.selected:colors.surface;
  return <Pressable ref={buttonRef} accessibilityRole={role} accessibilityLabel={label} accessibilityHint={today?'Today':undefined} accessibilityValue={accessibilityValue} accessibilityState={{checked:selected,disabled,expanded}}
    disabled={disabled} onPress={onPress} android_ripple={{color:colors.ripple}}
    style={[styles.button,{backgroundColor,borderColor:today?colors.accent:'transparent',opacity:disabled?0.48:1},style]}>
    <Text style={[styles.controlText,{color:primary?colors.onAccent:colors.accent}]}>{text??label}</Text>
  </Pressable>;
}
function MonthChoices({dark,month,minimum,value,choose}:Theme&{month:string;minimum:string;value:string;choose(month:string):void}) {
  const year=monthYear(month);
  return <View accessibilityRole="radiogroup" style={styles.monthChoices}>{monthNames.map((name,index)=>{
    const key=isoMonth(year,index);
    return <CalendarButton key={key} dark={dark} label={`${name} ${year}`} text={name} style={styles.monthChoice}
      selected={value.slice(0,7)===key} disabled={key<minimum} onPress={()=>choose(key)}/>;
  })}</View>;
}
function DayChoices({dark,month,minimum,value,choose}:Theme&{month:string;minimum:string;value:string;choose(date:string):void}) {
  const [width,setWidth]=useState(344);
  const cellWidth=Math.floor(width/7),calendar=cellWidth>=44;
  const today=localToday(),colors=palette(dark);
  const dayStyle:ViewStyle=calendar?{width:cellWidth,minWidth:cellWidth}:{width:'100%'};
  const first=monthDate(month),last=monthDate(month);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return <View accessibilityRole="radiogroup" onLayout={event=>setWidth(event.nativeEvent.layout.width)} style={styles.dayChoices}>
    {calendar?<>
      {weekdayNames.map(day=><Text key={day} style={[styles.weekday,{color:colors.muted,width:cellWidth}]}>{day}</Text>)}
      {Array.from({length:first.getUTCDay()},(_,index)=><View key={index} style={{width:cellWidth}}/>)}
    </>:null}
    {Array.from({length:last.getUTCDate()},(_,index)=>{
      const day=index+1,key=`${month}-${String(day).padStart(2,'0')}`;
      const date=new Date(`${key}T00:00:00Z`);
      return <CalendarButton key={key} dark={dark} label={dateFormat.format(date)} text={calendar?String(day):`${weekdayFormat.format(date)} ${day}`}
        style={[styles.day,dayStyle]} today={key===today} selected={key===value} disabled={key<minimum} onPress={()=>choose(key)}/>;
    })}
  </View>;
}
function YearChoice({dark,year,firstYear,onChoose}:Theme&{year:number;firstYear:number;onChoose(year:number):void}) {
  const [value,setValue]=useState(String(year));
  const colors=palette(dark),target=Number(value);
  const valid=/^\d{1,4}$/.test(value)&&target>=firstYear;
  const choose=()=>{if(valid)onChoose(target);};
  return <View style={styles.yearChoice}>
    <Text style={[styles.fieldLabel,{color:colors.text}]}>Year</Text>
    <TextInput accessibilityLabel="Calendar year" value={value} onChangeText={setValue} onSubmitEditing={choose}
      keyboardType="number-pad" returnKeyType="done" maxLength={4} selectTextOnFocus autoFocus selectionColor={colors.accent}
      style={[styles.input,{color:colors.text,borderColor:colors.inputBorder,backgroundColor:colors.surface}]}/>
    <CalendarButton dark={dark} label="Go to year" disabled={!valid} onPress={choose} primary/>
  </View>;
}
const calendarSteps={month:{months:1,precision:7},year:{months:12,precision:4}};
function CalendarNavigation({dark,month,minimum,showMonths,onMonth,onChooseMonth,onChooseYear}:Theme&{month:string;minimum:string;showMonths:boolean;onMonth(month:string):void;onChooseMonth():void;onChooseYear():void}) {
  const unit=showMonths?'year':'month';
  const {months,precision}=calendarSteps[unit];
  const period=(value:string)=>value.slice(0,precision);
  const displayedMonth=monthNames[monthIndex(month)],displayedYear=String(monthYear(month));
  const previous=shiftMonth(month,-months);
  const next=shiftMonth(month,months);
  return <View style={styles.navigation}>
    <CalendarButton dark={dark} label={`Previous ${unit}`} text="‹" disabled={period(month)<=period(minimum)}
      onPress={()=>onMonth(previous<minimum?minimum:previous)}/>
    <View style={styles.periodControls}>
      {!showMonths?<CalendarButton dark={dark} label="Choose month" text={displayedMonth} accessibilityValue={{text:displayedMonth}} onPress={onChooseMonth}/>:null}
      <CalendarButton dark={dark} label="Choose year" text={displayedYear} accessibilityValue={{text:displayedYear}} onPress={onChooseYear}/>
    </View>
    <CalendarButton dark={dark} label={`Next ${unit}`} text="›" disabled={period(month)>=period(lastMonth)} onPress={()=>onMonth(next)}/>
  </View>;
}

type PickerProps=Theme&{title:string;value:string;minimum?:string;monthOnly?:boolean;onChoose(value:string):void;onClose():void};
export function DatePicker({dark,title,value,minimum=firstDate,monthOnly=false,onChoose,onClose}:PickerProps) {
  const first=isDate(minimum)?minimum:firstDate,firstMonth=first.slice(0,7);
  const home=monthOnly?'months':'days';
  const [month,setMonth]=useState(()=>startingMonth(value,first,monthOnly));
  const [pane,setPane]=useState<'days'|'months'>(home);
  const [choosingYear,setChoosingYear]=useState(false);
  const choose=(date:string)=>{onChoose(date);onClose();};
  const browse=(target:string)=>{setMonth(target);setPane(home);};
  const chooseYear=(year:number)=>{
    const target=isoMonth(year,monthIndex(month));
    setMonth(target<firstMonth?firstMonth:target);
    setChoosingYear(false);
  };
  const close=()=>{
    if(choosingYear)setChoosingYear(false);
    else if(pane!==home)setPane(home);
    else onClose();
  };
  return <DetailModal dark={dark} title={title} onClose={close} sheet dismissOutside compactClose contentPadding={6}>
    {choosingYear?<YearChoice dark={dark} year={monthYear(month)} firstYear={monthYear(first)} onChoose={chooseYear}/>:<>
      <CalendarNavigation dark={dark} month={month} minimum={firstMonth} showMonths={pane==='months'}
        onMonth={setMonth} onChooseMonth={()=>setPane('months')} onChooseYear={()=>setChoosingYear(true)}/>
      {pane==='months'?<MonthChoices dark={dark} month={month} minimum={firstMonth} value={value} choose={monthOnly?choose:browse}/>:
        <DayChoices dark={dark} month={month} minimum={first} value={value} choose={choose}/>}
    </>}
  </DetailModal>;
}

function typedDateError(value:string,validate:boolean|undefined,blurred:boolean) {
  if(!validate||!value)return '';
  if(!blurred&&value.length<10)return '';
  return isDate(value)?'':'Enter a valid date as YYYY-MM-DD.';
}

type FieldProps=Theme&{label:string;title?:string;value:string;minimum?:string;monthOnly?:boolean;disabled?:boolean;error?:string;validate?:boolean;onChange(value:string):void};
export function DateField({dark,label,title,value,minimum,monthOnly,disabled,error,validate,onChange}:FieldProps) {
  const [open,setOpen]=useState(false),[blurred,setBlurred]=useState(false);
  const colors=palette(dark),{remember}=useAccessibilityReturnFocus(open);
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const pickerTitle=title??`Choose ${label.replace(/ \((?:optional )?YYYY-MM-DD\)$/,'')}`;
  const message=error??typedDateError(value,validate,blurred);
  return <View style={styles.field}>
    <Text style={[styles.fieldLabel,{color:colors.text}]}>{label}</Text>
    <View style={styles.fieldRow}>
      <TextInput accessibilityLabel={label} accessibilityHint={message||undefined} editable={!disabled} value={value} onChangeText={onChange}
        onBlur={()=>setBlurred(true)} autoCapitalize="none" autoCorrect={false}
        placeholder={monthOnly?'YYYY-MM':'YYYY-MM-DD'} placeholderTextColor={colors.muted} selectionColor={colors.accent}
        style={[styles.input,styles.dateInput,{color:colors.text,borderColor:message?colors.error:colors.inputBorder,backgroundColor:colors.surface}]}/>
      <CalendarButton dark={dark} label={pickerTitle} text="Calendar" expanded={open} disabled={disabled} buttonRef={trigger} onPress={()=>{remember(trigger);setOpen(true);}}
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
