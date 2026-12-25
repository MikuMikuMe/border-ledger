// The picker renders at most BOUNDED rows (plus its count note). Expected
// labels are the full match list from the fixture; readiness requires the
// rendered rows to be exactly the bounded prefix, not merely a matching start.
export const BOUNDED_ROWS=50;
export function boundedLabelsMatch(labels,expected){
  const n=Math.min(expected.length,BOUNDED_ROWS);
  if(labels.length!==n)return false;
  return JSON.stringify(labels)===JSON.stringify(expected.slice(0,n));
}

// Runs in the isolated page. Only a trusted input starts a sample.
export function arm(spec){
  const {event,selector,route,query,expected,offline}=spec;
  const find=css=>document.querySelector(css);
  const visible=el=>el?.getClientRects().length&&!el.matches(':disabled')&&!el.closest('[inert]');
  const mark={event,frames:[]};
  const release={keydown:'keyup',pointerdown:'pointerup'}[event];
  const controller=new AbortController();
  const options={capture:true,signal:controller.signal};
  const picker=query!==undefined;
  const refresh=spec.count!==undefined;
  const ready=picker?pickerReady:refresh?refreshReady:targetReady;
  const alert=errorSelector();
  function errorSelector(){
    if(picker)return '.category-picker [role=alert]';
    if(!refresh)return spec.alert;
    return spec.legacy?'.recurring-state-panel.is-error':'.workspace-refresh-error';
  }
  function pickerItems(){
    const select=find('.category-picker > select');
    if(select)return boundedSelect(select);
    return draftItems();
  }
  function boundedSelect(select){
    const all=[...select.options].slice(1);
    // The picker bounds rendered options to 50 (plus a disabled count line);
    // readiness only needs every rendered row usable.
    const choices=all.filter(row=>usableOption(row));
    mark.renderedOptions=choices.length;
    mark.totalOptions=all.length;
    mark.countOption=all.find(row=>row.disabled)?.label??null;
    return {target:select,choices,labels:all.filter(row=>!row.disabled&&row.value).map(row=>row.label)};
  }
  function usableOption(row){return !row.disabled&&Boolean(row.value);}
  function draftItems(){
    const choices=[...document.querySelectorAll('.draft-category [role=option]')]
      .filter(row=>!row.lastChild.textContent.startsWith('Create “'));
    mark.renderedOptions=choices.length;
    mark.boundedNote=find('.draft-category [role="status"]')?.textContent??null;
    return {target:choices[0],choices,labels:choices.map(row=>row.lastChild.textContent)};
  }
  function pickerReady(){
    const field=find(selector);
    if(!visible(field))return false;
    if(document.activeElement!==field||field.value!==query)return false;
    const {target,choices,labels}=pickerItems();
    mark.rows=labels;
    mark.focused=true;
    // The journey passes the bounded expectation (the fixture prefix of at most
    // BOUNDED_ROWS labels); rendered labels must equal it in length and order.
    const length=spec.expectedLength??expected.length;
    return visible(target)&&choices.every(row=>!row.disabled)&&labels.length===length&&JSON.stringify(labels)===JSON.stringify(expected);
  }
  function current(){
    return find('.nav-item[aria-current] span')?.textContent===route;
  }
  function feedReady(){
    const revision='Synthetic revision '+spec.recurring;
    if(!document.body.innerText.includes(revision))return false;
    mark.feedRevision=spec.recurring;
    return true;
  }
  function refreshReady(){
    if(offline)return false;
    if(spec.recurring){
      if(!feedReady())return false;
      if(spec.legacy)return true;
    }
    return revisionReady();
  }
  function revisionReady(){
    const count=find('.app-nav .nav-count')?.textContent??'0';
    const dot=!!find('.notification-dot');
    mark.revision=count;
    if(Number(count)!==spec.count||dot!==(spec.count>0))return false;
    mark.revisionMs??=performance.now()-mark.press;
    return find(selector)?.getAttribute('aria-busy')==='false';
  }
  function targetMatches(target){
    if(spec.top!==undefined)return target.getBoundingClientRect().top!==spec.top;
    if(spec.focus)return target===document.activeElement&&(!spec.input||target.value===spec.input);
    if(spec.contains)return target.textContent.includes(spec.contains);
    return true;
  }
  function targetReady(){
    const target=find(selector);
    return visible(target)&&targetMatches(target);
  }
  function recordCachedFeed(){
    const text=find('.recurring-state-panel')?.textContent;
    if(text?.includes('Synthetic revision'))mark.feedVisibleMs??=performance.now()-mark.press;
  }
  function acknowledged(){
    if(find(selector+'[aria-busy=true]')||find('.recurring-state-panel .is-spinning'))return true;
    return refreshReady()||failed();
  }
  function feedback(){
    if(refresh)return acknowledged();
    if(spec.previous)return find('.home-axis .is-active')?.textContent!==spec.previous;
    if(!picker)return spec.tab||ready();
    if(!query)return visible(find('.draft-category input:focus, .category-picker-extra[open] input'));
    return find(selector)?.value===query;
  }
  function failed(){
    if(!offline||!alert)return false;
    return visible(find(alert))&&!ready();
  }
  function watchDomCommit(){
    const observer=new MutationObserver(()=>{
      if(mark.press==null)return;
      if(!current()||!find(selector))return;
      mark.domCommitMs=performance.now()-mark.press;
      observer.disconnect();
    });
    observer.observe(document.body,{childList:true,subtree:true});
    controller.signal.addEventListener('abort',()=>observer.disconnect());
  }
  function watchMoves(){
    mark.moves=[];
    document.addEventListener(event,e=>{
      if(e.isTrusted)mark.moves.push({x:e.clientX,y:e.clientY,at:performance.now()});
    },options);
  }
  function watchRelease(){
    document.addEventListener(release,e=>{
      if(e.isTrusted&&mark.release==null)mark.release=performance.now();
    },options);
  }
  function watchInput(frame){
    document.addEventListener(event,e=>{
      if(!e.isTrusted||mark.press!=null)return;
      mark.press=performance.now();
      mark.frames.push(window.lastPulseFrame);
      requestAnimationFrame(frame);
    },options);
    if(release)watchRelease();
  }
  window.observation=new Promise(resolve=>{
    function finish(error){
      clearTimeout(timer);
      controller.abort();
      resolve({...mark,error,usableMs:error?null:mark.usableMs,feedbackMs:mark.feedbackMs??null});
    }
    const timer=setTimeout(()=>finish(mark.press==null?'unmatched input':'correct content timeout'),3500);
    const minFrames=event==='wheel'?10:3;
    const feedTab=spec.tab&&route==='Recurring payments';
    function recordFeedback(){
      if(feedTab)recordCachedFeed();
      if(feedback())mark.feedbackMs??=performance.now()-mark.press;
    }
    function observe(){
      if(!current())return;
      recordFeedback();
      if(release&&mark.release==null)return;
      if(failed())return finish('offline');
      if(!ready())return;
      mark.usableMs??=performance.now()-mark.press;
      if(mark.frames.length>=minFrames)finish(null);
    }
    function frame(t){
      mark.frames.push(t);
      observe();
      if(!controller.signal.aborted)requestAnimationFrame(frame);
    }
    if(spec.tab)watchDomCommit();
    if(event==='pointermove')watchMoves();
    watchInput(frame);
  });
}
