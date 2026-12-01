import {expect,it} from 'vitest';
import {analysisBlocks} from '../shared/analysis-format';
it('separates headings, bullets and paragraphs and removes emphasis markers',()=>{
 expect(analysisBlocks('## Spending\n- **Food:** up $20\n\nA short note.')).toEqual([{kind:'heading',text:'Spending'},{kind:'bullet',text:'Food: up $20',markup:'**Food:** up $20'},{kind:'paragraph',text:'A short note.'}]);
});
