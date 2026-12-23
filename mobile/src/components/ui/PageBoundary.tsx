import React,{Component,type ReactNode} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from './palette';
import {pulseText} from './typography';
import {shape,space} from '../../../../shared/ui/pulse';

type Props={dark:boolean;children:ReactNode;resetKey?:string};
type Inner=Props&{text:string;retry:string};
type State={failed:boolean};

class Boundary extends Component<Inner,State>{
  state:State={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidUpdate(previous:Inner){
    if(previous.resetKey!==this.props.resetKey&&this.state.failed)this.setState({failed:false});
  }
  private retry=()=>this.setState({failed:false});
  render(){
    if(!this.state.failed)return this.props.children;
    const p=palette(this.props.dark);
    return <View accessibilityRole="alert" style={[styles.fallback,{backgroundColor:p.surface,borderColor:p.rule}]}>
      <Text style={[pulseText.body,{color:p.ink}]}>{this.props.text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={this.props.retry} onPress={this.retry} android_ripple={{color:p.ripple}}
        style={[styles.button,{borderColor:p.boundary}]}>
        <Text style={[pulseText.amount,{color:p.accent}]}>{this.props.retry}</Text>
      </Pressable>
    </View>;
  }
}

const styles=StyleSheet.create({
  fallback:{flex:1,justifyContent:'center',alignItems:'center',gap:space.related,padding:space.gutter,borderWidth:1},
  button:{minHeight:shape.target,minWidth:shape.target,justifyContent:'center',alignItems:'center',paddingHorizontal:space.inset,borderWidth:1,borderRadius:shape.control},
});

export function PageBoundary(props:Props){
  const {t}=useMobileLanguage();
  return <Boundary {...props} text={t('This page could not be shown.')} retry={t('Try again')}/>;
}
