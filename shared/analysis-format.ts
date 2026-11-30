export type AnalysisBlock={kind:'heading'|'bullet'|'paragraph';text:string};
export function analysisBlocks(answer:string):AnalysisBlock[] {
 return answer.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
  const heading=/^#{1,6}\s+/.test(line),bullet=/^(?:[-*•]|\d+[.)])\s+/.test(line);
  return {kind:heading?'heading':bullet?'bullet':'paragraph',text:line.replace(/^#{1,6}\s+|^(?:[-*•]|\d+[.)])\s+/,'').replace(/\*\*(.*?)\*\*/g,'$1').replace(/__(.*?)__/g,'$1')};
 });
}
