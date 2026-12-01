import type {CategoryServices} from '../features/finance/categoryServices';
import {report,transaction} from './financeFixtures';
export const categoryFixture:CategoryServices={
 readCategories:async()=>JSON.stringify({treeVersion:'fixture-tree-1',categories:[{name:'Food',archived:false,parent:null,position:0},{name:'Restaurants',archived:false,parent:'Food',position:0},{name:'Groceries',archived:false,parent:'Food',position:1},{name:'Transport',archived:false,parent:null,position:1},{name:'Old category',archived:true,restorable:true}]}),
 createCategory:async()=>JSON.stringify({ok:true}),
 categoryAction:async(action,body)=>{const input=JSON.parse(body);return JSON.stringify(action==='preview'?{from:input.from,to:input.to,transactions:2,budget:{allocations:1},conflicts:[],version:'a'.repeat(64)}:{ok:true});},
 readReport:async()=>report,
 readTransactions:async()=>({items:[{...transaction,editRevision:transaction.editRevision??null,sourceAmountMinor:transaction.sourceAmountMinor??null}],nextCursor:null,limit:50}),
};
