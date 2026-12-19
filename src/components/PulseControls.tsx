import {pointIndex} from '../../shared/pulse-home';
import {useId,useLayoutEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import './pulse-controls.css';

type Action={label:string;onClick():void};

export function Money({amount,currency,hero}:{amount:string;currency:string;hero?:boolean}) {
  return <bdi className={hero?'pulse-hero':'pulse-amount'} dir="ltr">
    {amount.split(/(?<=,)/).map((part,index)=><span key={index}>{index>0&&<wbr/>}{part}</span>)}{' '}
    <span className={hero?'pulse-unit':undefined}>{currency}</span>
  </bdi>;
}

export function PulseRow({label,onClick,children,selected}:Action&{children?:ReactNode;selected?:boolean}){
  return <button type="button" className="pulse-row" aria-pressed={selected} onClick={onClick}>
    <span>{selected&&<span aria-hidden>✓ </span>}{label}</span>{children}
  </button>;
}

export function ActionMenu({label,actions}:{label:string;actions:Action[]}){
  return <div role="group" aria-label={label}>{actions.map(action=><PulseRow key={action.label} {...action}/>)}</div>;
}

export function PulseSheet({label,onClose,children}:{label:string;onClose():void;children:ReactNode}){
  const sheet=useRef<HTMLDialogElement>(null),title=useId();
  useLayoutEffect(()=>{
    const node=sheet.current!;
    const opener=document.activeElement;
    node.showModal();
    return ()=>{
      node.close();
      if(opener instanceof HTMLElement)opener.focus();
    };
  },[]);
  return <dialog ref={sheet} className="pulse-sheet" aria-labelledby={title}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <h2 id={title} className="pulse-section">{label}</h2>
    {children}
  </dialog>;
}

export function Status({message,undo}:{message:string;undo?:Action}){
  return <div className="pulse-status"><span role="status">{message}</span>
    {undo&&<button type="button" className="text-button" onClick={undo.onClick}>{undo.label}</button>}
  </div>;
}

type Selection={insetRatio?:number;allowReselect?:boolean;label:string;points:string[];index:number;onSelect(index:number):void;children?:ReactNode|((index:number)=>ReactNode)};
function isPrimaryPress(event:PointerEvent){return event.isPrimary&&event.button===0;}
function canPreview(event:PointerEvent,preview:number|null){
  return event.isPrimary&&preview!==null;
}

function selectPoint({index,points,onSelect,allowReselect}:Selection,next:number) {
  if(points[next]===undefined)return;
  if(allowReselect||next!==index)onSelect(next);
}

export function ChartSelection(props:Selection){
  const {label,points,index,children}=props;
  const [preview,setPreview]=useState<number|null>(null);
  const last=points.length-1;
  if(last<0)return null;
  function handleKey(event:React.KeyboardEvent<HTMLDivElement>){
    if(event.key==='Escape'&&preview!==null){event.preventDefault();cancel();return;}
    const keys:Record<string,number>={Home:0,End:last,ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index+1,ArrowDown:index-1};
    if(!Object.hasOwn(keys,event.key))return;
    event.preventDefault();
    selectPoint(props,keys[event.key]);
  }
  function point(event:PointerEvent<HTMLDivElement>){
    const box=event.currentTarget.getBoundingClientRect();
    return pointIndex(event.clientX-box.left,box.width,points.length,box.width*(props.insetRatio??0));
  }
  const active=preview??index;
  function cancel(){
    setPreview(null);
  }
  return <div className="pulse-selector" role="slider" tabIndex={0} aria-label={label}
    aria-valuemin={0} aria-valuemax={last} aria-valuenow={index} aria-valuetext={points[index]}
    onKeyDown={handleKey}
    onPointerDown={event=>{
      if(!isPrimaryPress(event))return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setPreview(point(event));
    }}
    onPointerMove={event=>{if(canPreview(event,preview))setPreview(point(event));}}
    onLostPointerCapture={cancel} onPointerCancel={cancel} onBlur={cancel}
    onPointerUp={event=>{
      if(!canPreview(event,preview))return;
      setPreview(null);
      selectPoint(props,point(event));
    }}>
    {typeof children==='function'?children(active):<>{children}<span aria-hidden>{points[active]}</span></>}
  </div>;
}
