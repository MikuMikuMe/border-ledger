export type AnalysisBlock={kind:'heading'|'bullet'|'paragraph';text:string;markup?:string};
export function analysisBlocks(answer:string):AnalysisBlock[] {
  return answer.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
    const heading=/^#{1,6}\s+/.test(line),bullet=/^(?:[-*•]|\d+[.)])\s+/.test(line);
    const markup=line.replace(/^#{1,6}\s+|^(?:[-*•]|\d+[.)])\s+/,'');
    const text=markup.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g,(_match,stars,underscores)=>stars??underscores);
    return {kind:heading?'heading':bullet?'bullet':'paragraph',text,...(markup!==text?{markup}:{})};
  });
}

export function observationParts(block:AnalysisBlock) {
  return (block.markup??block.text).split(/(\*\*[^*]+\*\*|__[^_]+__)/g).map((text,index)=>({
    text:index%2 ? text.slice(2,-2) : text,
    bold:Boolean(index%2),
  }));
}
