import {Component,type ReactNode} from 'react';
import {useWebLanguage} from '../i18n/web-language';

type Props={children:ReactNode;resetKey?:string};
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
    return <div className="page-fallback" role="alert">
      <p>{this.props.text}</p>
      <button type="button" className="outline-button" onClick={this.retry}>{this.props.retry}</button>
    </div>;
  }
}

export function PageBoundary(props:Props){
  const {t}=useWebLanguage();
  return <Boundary {...props} text={t('This page could not be shown.')} retry={t('Try again')}/>;
}
