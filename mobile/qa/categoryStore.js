import {categoryRows} from '../../src/domain/category-tree.ts';
export function categoryStore(seed) {
  let revision=1;
  const entries=seed.categories;
  const item=name=>entries.find(row=>row.name===name);
  const archived=item('Archived bills');
  archived.categoryId='archived-bills';
  function revisionConflict(){
    return Object.assign(Error('Revision conflict'),{code:'revision_conflict'});
  }
  const check=version=>{if(version!==undefined && version!==String(revision))throw revisionConflict();};
  function create({name,parent=null}) {
    if(item(name)) throw Error('Duplicate category');
    const row={name,parent,archived:false,position:entries.length};
    if(seed.id?.startsWith('comparison-') && name==='Skin Care')row.categoryId='qa-skin-care';
    entries.push(row);
  }
  function invalidParent(name,parent) {
    const destination=categoryRows(entries).find(child=>child.category.name===parent);
    return (parent && !destination) || destination?.path.includes(name);
  }
  function move({name,parent=null,before=null}) {
    const row=item(name);
    if(!row || invalidParent(name,parent))throw Error('Invalid destination');
    const siblings=entries.filter(child=>child.name!==name && child.parent===parent).sort((a,b)=>a.position-b.position);
    const index=before?siblings.findIndex(child=>child.name===before):siblings.length;
    if(index<0)throw Error('Invalid sibling');
    row.parent=parent;siblings.splice(index,0,row);siblings.forEach((child,position)=>{child.position=position;});
  }
  const removed=new Map();
  function archiveReview({name,categoryId,treeVersion}){
    if(!archived.archived||item(name)!==archived)throw Error('Unavailable archive');
    if(categoryId!==archived.categoryId||treeVersion!==String(revision))throw revisionConflict();
    return {name,categoryId,treeVersion,version:revision.toString(16).padStart(64,'0'),
      transactions:0,plans:0,aliases:0,children:[],retained:false};
  }
  const actions={create,move,
    purge(input){
      const review=archiveReview(input);
      if(input.confirm!==true||input.version!==review.version)throw Error('Unconfirmed deletion');
      entries.splice(entries.indexOf(archived),1);
    },
    remove({name}){
      const branch=categoryRows(entries).filter(row=>row.path.includes(name)).map(row=>row.category);
      removed.set(name,branch);branch.forEach(row=>{row.archived=true;row.restorable=row.name===name;});
    },
    restore({name}){
      for(const row of removed.get(name)??[item(name)]){row.archived=false;row.restorable=false;}
    },
    cleanup({from,to,version}){
      check(version);
      const source=item(from);
      if(!source || !to.trim())throw Error('Invalid category');
      const existing=item(to);
      for(const row of entries)if(row.parent===from)row.parent=to;
      if(existing){source.archived=true;source.restorable=false;}else{source.name=to;}
      for(const row of seed.transactions)if(row.category===from)row.category=to;
    },
  };
  function cleanupReview({from,to}){
    const transactions=seed.transactions.filter(row=>row.category===from).length;
    return {from,to,transactions,budget:{},conflicts:[],version:String(revision)};
  }
  function change(action,input) {
    if(['move','purge'].includes(action) && seed.concurrentMove){move(seed.concurrentMove);delete seed.concurrentMove;revision++;}
    check(input.treeVersion);
    if(action==='purge-preview')return JSON.stringify(archiveReview(input));
    if(action==='preview')return JSON.stringify(cleanupReview(input));
    if(!Object.hasOwn(actions,action))throw Error('Unsupported probe category operation');
    actions[action](input);revision++;
    return '{"ok":true}';
  }
  return {readCategories:async()=>JSON.stringify({treeVersion:String(revision),categories:entries}),
    categoryAction:async(action,body)=>change(action,JSON.parse(body)),createCategory:async(name)=>change('create',{name})};
}
