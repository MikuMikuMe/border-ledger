// Runs in the isolated page. Only a trusted input starts a sample.
export function arm(spec){
  const {event,selector,route,query,expected,offline}=spec;
  const find=css=>document.querySelector(css);
  const visible=el=>el?.getClientRects().length&&!el.matches(':disabled')&&!el.closest('[inert]');
  const mark={event,frames:[]};
  const release={keydown:'keyup',pointerdown:'pointerup'}[event];
  const controller=new AbortController();
  const options={capture:true,signal:controller.signal};
  function pickerReady(){
    const field=find(selector);
    if(!visible(field))return false;
    if(document.activeElement!==field||field.value!==query)return false;
    const select=find('.category-picker > select');
    const rows=select?[...select.options].slice(1):[...document.querySelectorAll('.draft-category [role=option]')];
    const choices=select?rows:rows.filter(row=>!row.lastChild.textContent.startsWith('Create “'));
    const labels=choices.map(row=>select?row.label:row.lastChild.textContent);
    mark.rows=labels;
    mark.focused=true;
    return visible(select??choices[0])&&choices.every(row=>!row.disabled)&&JSON.stringify(labels)===JSON.stringify(expected);
  }
  function current(){
    return find('.nav-item[aria-current] span')?.textContent===route;
  }
  function refreshReady(){
    if(offline)return false;
    if(spec.recurring){
      const revision='Synthetic revision '+spec.recurring;
      if(!document.body.innerText.includes(revision))return false;
      mark.feedRevision=spec.recurring;
      if(spec.legacy)return true;
    }
    const count=find('.app-nav .nav-count')?.textContent??'0';
    const dot=!!find('.notification-dot');
    mark.revision=count;
    if(Number(count)!==spec.count||dot!==(spec.count>0))return false;
    mark.revisionMs??=performance.now()-mark.press;
    return find(selector)?.getAttribute('aria-busy')==='false';
  }
  function ready(){
    if(query!==undefined)return pickerReady();
    if(spec.count!==undefined)return refreshReady();
    const target=find(selector);
    if(!visible(target))return false;
    if(spec.top!==undefined)return target.getBoundingClientRect().top!==spec.top;
    if(spec.focus)return target===document.activeElement&&(!spec.input||target.value===spec.input);
    if(spec.contains)return target.textContent.includes(spec.contains);
    return true;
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
    if(spec.count!==undefined)return acknowledged();
    if(spec.previous)return find('.home-axis .is-active')?.textContent!==spec.previous;
    if(query===undefined)return spec.tab||ready();
    if(!query)return visible(find('.draft-category input:focus, .category-picker-extra[open] input'));
    return find(selector)?.value===query;
  }
  function failed(){
    if(!offline)return false;
    if(query!==undefined)return visible(find('.category-picker [role=alert]'))&&!pickerReady();
    if(spec.count!==undefined)return visible(find(spec.legacy?'.recurring-state-panel.is-error':'.workspace-refresh-error'));
    return !!spec.alert&&visible(find(spec.alert))&&!ready();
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
    function observe(){
      if(!current())return;
      if(feedTab)recordCachedFeed();
      if(feedback())mark.feedbackMs??=performance.now()-mark.press;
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
    if(spec.tab){
      const observer=new MutationObserver(()=>{
        if(mark.press==null||!current()||!find(selector))return;
        mark.domCommitMs=performance.now()-mark.press;
        observer.disconnect();
      });
      observer.observe(document.body,{childList:true,subtree:true});
      controller.signal.addEventListener('abort',()=>observer.disconnect());
    }
    if(event==='pointermove'){
      mark.moves=[];
      document.addEventListener(event,e=>{
        if(e.isTrusted)mark.moves.push({x:e.clientX,y:e.clientY,at:performance.now()});
      },options);
    }
    document.addEventListener(event,e=>{
      if(!e.isTrusted||mark.press!=null)return;
      mark.press=performance.now();
      mark.frames.push(window.lastPulseFrame);
      requestAnimationFrame(frame);
    },options);
    if(release)document.addEventListener(release,e=>{
      if(e.isTrusted&&mark.release==null)mark.release=performance.now();
    },options);
  });
}
