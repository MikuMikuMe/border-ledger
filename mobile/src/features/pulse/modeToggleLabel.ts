// The Quick look / Chart pill names where the press goes, then the view being left.
// Same pairing as the web button: the spoken label starts with the visible target.
export function modeToggleLabel(chart:boolean,text:(key:'quick'|'chart')=>string){
  return text(chart?'quick':'chart')+' · '+text(chart?'chart':'quick');
}
